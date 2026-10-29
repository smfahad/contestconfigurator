import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { computeStages, pipelinePy, type DependsOn } from '@cc/rule-engine';
import { HttpError, one, pool, q, tx, type Db } from '../db.ts';
import { loadCatalogue } from '../library.ts';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const body = z.object({
  code: z.string().trim().min(1, 'Add a contest code').max(40),
  name: z.string().trim().min(1, 'Add a contest name').max(160),
  description: z.string().max(2000).default(''),
  start_date: date.default(null),
  end_date: date.default(null),
  status: z.enum(['DRAFT', 'ACTIVE', 'CLOSED']).default('DRAFT'),
  config: z.record(z.unknown()).default({}),
  rules: z.array(z.object({
    rule_id: z.string().uuid(),
    rule_version_id: z.string().uuid(),
    usage: z.string().trim().min(1).max(60).default('GENERAL'),
  })).default([]),
}).refine(b => !b.start_date || !b.end_date || b.end_date >= b.start_date, { message: 'The contest must end on or after its start date', path: ['end_date'] });

async function contestRules(db: Db, contestId: string) {
  return q(db, `SELECT cr.rule_id, cr.rule_version_id, cr.usage, cr.sort_order, r.rule_no, r.name, r.output_column,
      r.latest_version, r.archived_at, v.version, v.kind, v.output_type, v.readable_text, v.depends_on,
      lv.id AS latest_version_id
    FROM contest_rule cr
    JOIN rule r ON r.id = cr.rule_id
    JOIN rule_version v ON v.id = cr.rule_version_id
    LEFT JOIN rule_version lv ON lv.rule_id = r.id AND lv.version = r.latest_version
    WHERE cr.contest_id = $1 ORDER BY cr.sort_order, r.rule_no`, [contestId]);
}

async function saveRules(db: Db, contestId: string, rules: z.infer<typeof body>['rules']) {
  await q(db, 'DELETE FROM contest_rule WHERE contest_id = $1', [contestId]);
  for (const [i, r] of rules.entries()) {
    const ok = await one(db, 'SELECT 1 FROM rule_version WHERE id = $1 AND rule_id = $2', [r.rule_version_id, r.rule_id]);
    if (!ok) throw new HttpError(422, 'A selected rule version no longer exists');
    await q(db, 'INSERT INTO contest_rule (contest_id, rule_id, rule_version_id, usage, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [contestId, r.rule_id, r.rule_version_id, r.usage, i]);
  }
}

/**
 * The contest's pipeline: its pinned rule versions plus the versions those read,
 * in stage order. If a rule is attached at one version but another rule was
 * published against a different one, the attached version wins and a warning says so.
 */
async function pipeline(contestId: string) {
  const contest = await one(pool, 'SELECT * FROM contest WHERE id = $1', [contestId]);
  if (!contest) throw new HttpError(404, 'Contest not found');
  const attached = await contestRules(pool, contestId);
  const warnings: string[] = [];
  type Node = { rule_id: string; version: number; attached: boolean };
  const chosen = new Map<string, Node>();
  attached.forEach(a => chosen.set(a.rule_id, { rule_id: a.rule_id, version: a.version, attached: true }));
  attached.filter(a => a.archived_at).forEach(a => warnings.push(`${a.output_column} is archived. It still runs at v${a.version}, but consider replacing it.`));

  const load = (ruleId: string, version: number) => one(pool, `SELECT v.*, r.rule_no FROM rule_version v JOIN rule r ON r.id = v.rule_id
    WHERE v.rule_id = $1 AND v.version = $2`, [ruleId, version]);
  const versions = new Map<string, any>();
  const queue = [...chosen.values()];
  while (queue.length) {
    const n = queue.shift()!;
    const v = await load(n.rule_id, n.version);
    if (!v) continue;
    versions.set(n.rule_id, v);
    for (const d of v.depends_on as DependsOn[]) {
      const have = chosen.get(d.rule_id);
      if (!have) {
        const dep = { rule_id: d.rule_id, version: d.version, attached: false };
        chosen.set(d.rule_id, dep);
        queue.push(dep);
      } else if (have.version !== d.version) {
        warnings.push(`${v.output_column} v${v.version} was published against ${d.output_column} v${d.version}, but this contest runs ${d.output_column} v${have.version}.`);
      }
    }
  }
  const stages = computeStages([...versions.values()].map(v => ({ id: v.rule_id, deps: (v.depends_on as DependsOn[]).map(d => d.rule_id) })));
  const steps = [...versions.values()]
    .map(v => ({ rule_id: v.rule_id, rule_no: v.rule_no, name: v.name, output_column: v.output_column, version: v.version, kind: v.kind,
      stage: stages.get(v.rule_id)!, attached: chosen.get(v.rule_id)!.attached, compiled_pyspark: v.compiled_pyspark, compiled_sql: v.compiled_sql }))
    .sort((a, b) => a.stage - b.stage || a.rule_no - b.rule_no);
  const pyspark = steps.length ? pipelinePy(steps, await loadCatalogue(pool), { start: contest.start_date, end: contest.end_date }) : '';
  return { steps: steps.map(({ compiled_pyspark, compiled_sql, ...s }) => s), pyspark, warnings };
}

export default async function contestRoutes(app: FastifyInstance) {
  app.get('/api/contests', async () => q(pool, `SELECT c.id, c.code, c.name, c.start_date, c.end_date, c.status, c.updated_at,
      (SELECT count(*)::int FROM contest_rule cr WHERE cr.contest_id = c.id) AS rule_count
    FROM contest c ORDER BY c.start_date DESC NULLS LAST, c.name`));

  app.get<{ Params: { id: string } }>('/api/contests/:id', async req => {
    const contest = await one(pool, 'SELECT * FROM contest WHERE id = $1', [req.params.id]);
    if (!contest) throw new HttpError(404, 'Contest not found');
    return { ...contest, rules: await contestRules(pool, contest.id) };
  });

  app.get<{ Params: { id: string } }>('/api/contests/:id/pipeline', async req => pipeline(req.params.id));

  app.post('/api/contests', async (req, reply) => {
    const b = body.parse(req.body);
    const id = await tx(async c => {
      if (await one(c, 'SELECT 1 FROM contest WHERE lower(code) = lower($1)', [b.code])) throw new HttpError(409, `Contest code ${b.code} is already used`);
      const row = await one(c, `INSERT INTO contest (code, name, description, start_date, end_date, status, config)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [b.code, b.name, b.description, b.start_date, b.end_date, b.status, JSON.stringify(b.config)]);
      await saveRules(c, row.id, b.rules);
      return row.id as string;
    });
    reply.code(201);
    return { id };
  });

  app.put<{ Params: { id: string } }>('/api/contests/:id', async req => {
    const b = body.parse(req.body);
    await tx(async c => {
      if (await one(c, 'SELECT 1 FROM contest WHERE lower(code) = lower($1) AND id <> $2', [b.code, req.params.id])) throw new HttpError(409, `Contest code ${b.code} is already used`);
      const row = await one(c, `UPDATE contest SET code = $2, name = $3, description = $4, start_date = $5, end_date = $6, status = $7,
          config = $8, updated_at = now() WHERE id = $1 RETURNING id`,
      [req.params.id, b.code, b.name, b.description, b.start_date, b.end_date, b.status, JSON.stringify(b.config)]);
      if (!row) throw new HttpError(404, 'Contest not found');
      await saveRules(c, req.params.id, b.rules);
    });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/contests/:id', async req => {
    const row = await one(pool, 'DELETE FROM contest WHERE id = $1 RETURNING id', [req.params.id]);
    if (!row) throw new HttpError(404, 'Contest not found');
    return { ok: true };
  });
}
