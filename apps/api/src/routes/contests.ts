import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { computeStages, type DependsOn } from '@cc/rule-engine';
import {
  contestPy, derivedColumn, normaliseConfig, routeLabel, ruleRefs, scopeFor, tabFor, validateAll,
  type BusinessInfo, type ContestConfig, type PipelineDoc, type ContestDoc, type RuleFacts, type ValidationContext,
} from '@cc/contest';
import { HttpError, one, q, type Db } from '../db.ts';
import { market } from '../market.ts';
import { engineContext } from '../library.ts';

/* The contest wizard (docs/screens.md): drafts save any time; submit checks every step (D-019, D-043). */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null);
const body = z.object({
  scope: z.string().nullable().default(null),
  bulletin_number: z.string().trim().max(40).default(''),
  name: z.string().trim().max(160).default(''),
  start_date: date,
  end_date: date,
  visible_until: date,
  submission_different: z.boolean().nullable().default(null),
  submission_start_date: date,
  submission_end_date: date,
  config: z.record(z.unknown()).default({}),
});

// The list tabs follow today's date where the business runs (D-018)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: market.time_zone }).format(new Date());
const COLUMNS = `id, scope, bulletin_number, name, start_date, end_date, visible_until, submission_different, submission_start_date,
  submission_end_date, status, config, submitted_at, approved_at, rejection_comment, created_at, updated_at`;

function toDoc(row: any): ContestDoc {
  return {
    scope: row.scope, bulletin_number: row.bulletin_number || '', name: row.name || '', start_date: row.start_date, end_date: row.end_date,
    visible_until: row.visible_until, submission_different: row.submission_different,
    submission_start_date: row.submission_start_date, submission_end_date: row.submission_end_date,
    config: normaliseConfig(row.config),
  };
}

/** Facts and display details for the rule versions a config pins */
async function ruleInfo(db: Db, config: ContestConfig) {
  const ids = [...new Set(ruleRefs(config).map(r => r.ref.rule_version_id))];
  if (!ids.length) return {};
  const rows = await q(db, `SELECT v.id AS rule_version_id, v.rule_id, r.rule_no, v.name, v.output_column, v.version, v.purpose,
      v.output_type, r.latest_version, lv.id AS latest_version_id, r.archived_at
    FROM rule_version v JOIN rule r ON r.id = v.rule_id
    LEFT JOIN rule_version lv ON lv.rule_id = r.id AND lv.version = r.latest_version
    WHERE v.id = ANY($1::uuid[])`, [ids]);
  return Object.fromEntries(rows.map(r => [r.rule_version_id, r]));
}

async function validationContext(db: Db, config: ContestConfig): Promise<ValidationContext> {
  const info = await ruleInfo(db, config);
  const lovRows = await q<{ list_code: string; code: string }>(db, 'SELECT list_code, code FROM lov WHERE active');
  const lovs: Record<string, Set<string>> = {};
  lovRows.forEach(r => (lovs[r.list_code] ||= new Set()).add(r.code));
  return { rules: new Map(Object.entries(info).map(([k, v]: [string, any]) => [k, { purpose: v.purpose, output_type: v.output_type } as RuleFacts])), lovs };
}

async function draftOrFail(db: Db, id: string) {
  const row = await one(db, 'SELECT * FROM contest WHERE id = $1 FOR UPDATE', [id]);
  if (!row) throw new HttpError(404, 'Contest not found');
  if (row.status !== 'DRAFT') throw new HttpError(409, 'Only draft contests can be changed');
  return row;
}

const numberTaken = (n: string, business?: string) =>
  new HttpError(409, `Bulletin number ${n} is already used by another contest${business ? ` in ${business}` : ''}`);

async function save(db: Db, business: BusinessInfo, id: string | null, raw: unknown) {
  const b = body.parse(raw);
  const config = normaliseConfig(b.config as Partial<ContestConfig>);
  // The register covers every business, so a number is only ever used once (D-020, D-077)
  const clash = b.bulletin_number && await one(db, `SELECT business FROM shared.contest_register
    WHERE lower(bulletin_number) = lower($1) AND contest_id IS DISTINCT FROM $2`, [b.bulletin_number, id]);
  if (clash) throw numberTaken(b.bulletin_number, market.businesses.find(m => m.schema === clash.business.toLowerCase())?.code);
  const vals = [b.bulletin_number, b.name, b.start_date, b.end_date, b.visible_until, b.submission_different,
    b.submission_different ? b.submission_start_date : null, b.submission_different ? b.submission_end_date : null, JSON.stringify(config),
    scopeFor(business, b.scope)];
  let cid = id;
  // Two people saving the same number at once both pass the check above; the register's index stops the second
  const taken = (e: any) => { throw e.constraint === 'contest_register_number_key' ? numberTaken(b.bulletin_number) : e; };
  if (!cid) {
    cid = (await one(db, `INSERT INTO contest (bulletin_number, name, start_date, end_date, visible_until, submission_different,
        submission_start_date, submission_end_date, config, scope) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`, vals).catch(taken)).id;
  } else {
    await draftOrFail(db, cid);
    await q(db, `UPDATE contest SET bulletin_number = $1, name = $2, start_date = $3, end_date = $4, visible_until = $5,
        submission_different = $6, submission_start_date = $7, submission_end_date = $8, config = $9, scope = $10, updated_at = now()
      WHERE id = $11`, [...vals, cid]).catch(taken);
  }
  // Keep contest_rule in step with config, so the rule library knows what's in use
  await q(db, 'DELETE FROM contest_rule WHERE contest_id = $1', [cid]);
  for (const { usage, ref } of ruleRefs(config)) {
    const ok = await one(db, 'SELECT 1 FROM rule_version WHERE id = $1 AND rule_id = $2', [ref.rule_version_id, ref.rule_id]);
    if (!ok) throw new HttpError(422, 'A chosen rule version no longer exists');
    await q(db, 'INSERT INTO contest_rule (contest_id, usage, rule_id, rule_version_id) VALUES ($1, $2, $3, $4)', [cid, usage, ref.rule_id, ref.rule_version_id]);
  }
  return cid!;
}

/**
 * Everything the pipeline needs for one contest: the configuration, every pinned rule
 * version (plus the versions they read), stages, base metric parents and participant IDs.
 */
async function exportDoc(pool: Db, business: BusinessInfo, id: string) {
  const row = await one(pool, `SELECT ${COLUMNS} FROM contest WHERE id = $1`, [id]);
  if (!row) throw new HttpError(404, 'Contest not found');
  const doc = toDoc(row);
  const c = doc.config;

  const rules: Record<string, any> = {};
  const queue = ruleRefs(c).map(r => r.ref.rule_version_id);
  while (queue.length) {
    const vid = queue.shift()!;
    if (rules[vid]) continue;
    const v = await one(pool, `SELECT v.id, v.rule_id, r.rule_no, v.version, v.name, v.output_column, v.kind, v.purpose, v.output_type,
        v.definition, v.depends_on, v.readable_text, v.compiled_sql, v.compiled_pyspark, v.combined_sql, v.combined_pyspark
      FROM rule_version v JOIN rule r ON r.id = v.rule_id WHERE v.id = $1`, [vid]);
    if (!v) continue;
    rules[vid] = v;
    for (const d of v.depends_on as DependsOn[]) {
      const dep = await one(pool, 'SELECT id FROM rule_version WHERE rule_id = $1 AND version = $2', [d.rule_id, d.version]);
      if (dep) queue.push(dep.id);
    }
  }
  const stages = computeStages(Object.values(rules).map(v => ({ id: v.id, deps: (v.depends_on as DependsOn[])
    .map(d => Object.values(rules).find(o => o.rule_id === d.rule_id && o.version === d.version)?.id).filter(Boolean) })));
  Object.values(rules).forEach(v => { v.stage = stages.get(v.id); });

  const baseMetrics = await q(pool, `SELECT code, label, attrs->>'parent' AS parent, attrs->>'attribute' AS attribute FROM lov WHERE list_code = 'BASE_METRIC'`);
  const fileIds = c.segments.map(s => s.participants?.id).filter(Boolean);
  const files = fileIds.length ? await q(pool, 'SELECT id, agent_ids FROM contest_file WHERE id = ANY($1::uuid[])', [fileIds]) : [];
  const segName = new Map(c.segments.map(s => [s.id, s.name]));
  const effective = (d: string | null, fallback: string | null) => (doc.submission_different ? d : fallback);

  return {
    schema_version: 1,
    contest: {
      id, business: business.code, scope: doc.scope, bulletin_number: doc.bulletin_number, name: doc.name, status: row.status,
      start_date: doc.start_date, end_date: doc.end_date, visible_until: doc.visible_until,
      // Equal to the contest period when the submission period isn't different (D-017)
      submission_start_date: effective(doc.submission_start_date, doc.start_date),
      submission_end_date: effective(doc.submission_end_date, doc.end_date),
    },
    segments: c.segments.map(s => ({ ...s, agent_ids: files.find(f => f.id === s.participants?.id)?.agent_ids ?? null })),
    metrics: c.metrics.map(m => ({ ...m, derived_column: derivedColumn(m.derived_name), base: baseMetrics.find(b => b.code === m.base_metric) ?? null })),
    gates: c.gates,
    reward_definitions: c.reward_definitions.map(d => ({ ...d, milestones: d.milestones.map(m => ({
      ...m, routes: m.routes.map(r => ({ ...r, label: routeLabel(m, r, segName), derived_columns: r.derived_names.map(derivedColumn) })),
    })) })),
    reward: c.reward,
    total_rewards: c.total_rewards,
    content: c.content,
    rules,
  };
}

export default async function contestRoutes(app: FastifyInstance) {
  app.get('/contests/:business', async req => {
    const { pool } = req.db;
    const t = today();
    const rows = await q(pool, `SELECT id, scope, bulletin_number, name, start_date, end_date, status, updated_at FROM contest
      ORDER BY start_date DESC NULLS FIRST, updated_at DESC`);
    return rows.map(r => ({ ...r, tab: tabFor(r.status, r.start_date, r.end_date, t) }));
  });

  app.get<{ Params: { id: string } }>('/contests/:business/:id', async req => {
    const { pool } = req.db;
    const row = await one(pool, `SELECT ${COLUMNS} FROM contest WHERE id = $1`, [req.params.id]);
    if (!row) throw new HttpError(404, 'Contest not found');
    const doc = toDoc(row);
    return {
      id: row.id, status: row.status, tab: tabFor(row.status, row.start_date, row.end_date, today()),
      submitted_at: row.submitted_at, approved_at: row.approved_at, rejection_comment: row.rejection_comment, updated_at: row.updated_at,
      doc, rule_info: await ruleInfo(pool, doc.config),
    };
  });

  app.get<{ Params: { id: string } }>('/contests/:business/:id/export', async req => exportDoc(req.db.pool, req.business, req.params.id));
  /** The same contest as one PySpark script that works out its results (D-058) */
  app.get<{ Params: { id: string } }>('/contests/:business/:id/export.py', async (req, reply) => {
    const { pool } = req.db;
    const doc = await exportDoc(pool, req.business, req.params.id);
    const { catalogue } = await engineContext(pool);
    const file = (doc.contest.bulletin_number || 'contest').replace(/[^A-Za-z0-9_-]+/g, '_');
    reply.type('text/x-python; charset=utf-8').header('Content-Disposition', `inline; filename="${file}.py"`);
    return contestPy(doc as unknown as PipelineDoc, catalogue, market);
  });

  app.post('/contests/:business', async (req, reply) => {
    const id = await req.db.tx(c => save(c, req.business, null, req.body));
    reply.code(201);
    return { id };
  });

  app.put<{ Params: { id: string } }>('/contests/:business/:id', async req => {
    await req.db.tx(c => save(c, req.business, req.params.id, req.body));
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/contests/:business/:id/submit', async req => req.db.tx(async c => {
    const row = await draftOrFail(c, req.params.id);
    const doc = toDoc(row);
    const issues = validateAll(doc, await validationContext(c, doc.config));
    if (issues.length) throw new HttpError(422, `${issues.length} thing${issues.length === 1 ? '' : 's'} to fix before submitting`, { issues });
    await q(c, `UPDATE contest SET status = 'PENDING_APPROVAL', submitted_at = now(), rejection_comment = '', updated_at = now() WHERE id = $1`, [row.id]);
    return { ok: true };
  }));

  // For now the same user can approve their own contest (D-018)
  app.post<{ Params: { id: string } }>('/contests/:business/:id/approve', async req => {
    const { pool } = req.db;
    const row = await one(pool, `UPDATE contest SET status = 'APPROVED', approved_at = now(), updated_at = now()
      WHERE id = $1 AND status = 'PENDING_APPROVAL' RETURNING id`, [req.params.id]);
    if (!row) throw new HttpError(409, 'Only contests pending approval can be approved');
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { comment?: string } }>('/contests/:business/:id/reject', async req => {
    const { pool } = req.db;
    const comment = z.string().trim().min(1, 'Say why the contest is being rejected').max(1000).parse(req.body?.comment ?? '');
    const row = await one(pool, `UPDATE contest SET status = 'DRAFT', rejection_comment = $2, submitted_at = NULL, updated_at = now()
      WHERE id = $1 AND status = 'PENDING_APPROVAL' RETURNING id`, [req.params.id, comment]);
    if (!row) throw new HttpError(409, 'Only contests pending approval can be rejected');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/contests/:business/:id', async req => {
    const { pool } = req.db;
    const row = await one(pool, `DELETE FROM contest WHERE id = $1 AND status <> 'APPROVED' RETURNING id`, [req.params.id]);
    if (!row) throw new HttpError(409, 'Approved contests can\'t be deleted');
    return { ok: true };
  });
}
