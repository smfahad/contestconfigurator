import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OUTPUT_PATTERN } from '@cc/rule-engine';
import { HttpError, one, pool, q, tx } from '../db.ts';
import { engineContext, libraryStages, publishRule, takenOutputs } from '../library.ts';

const header = z.object({
  name: z.string().trim().min(1, 'Add a rule name').max(120),
  output_column: z.string().trim().regex(OUTPUT_PATTERN, 'Output column: use capital letters, numbers and underscores, starting with a letter').max(80),
  description: z.string().max(500).default(''),
  purpose: z.enum(['ELIGIBILITY', 'DERIVATION', 'MILESTONE', 'REWARD', 'GENERAL']).default('GENERAL'),
});
// The definition is checked by the rule engine on publish; drafts may be incomplete
const definition = z.object({ schema_version: z.literal(1), kind: z.enum(['FLAG', 'AGGREGATE', 'CALC']) }).passthrough();
const saveBody = header.extend({ definition });

async function checkHeader(ruleId: string | null, h: z.infer<typeof header>) {
  const clash = await one(pool, 'SELECT name FROM rule WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2', [h.name, ruleId]);
  if (clash) throw new HttpError(409, `Another rule is already called ${clash.name}`);
  if ((await takenOutputs(pool, ruleId)).has(h.output_column))
    throw new HttpError(409, `${h.output_column} is already used by another rule or catalogue column`);
}

/** Rules that read this one, and contests that use it */
async function usage(id: string) {
  const contests = await q(pool, `SELECT DISTINCT c.id, c.bulletin_number, c.name, v.version FROM contest_rule cr
    JOIN contest c ON c.id = cr.contest_id JOIN rule_version v ON v.id = cr.rule_version_id
    WHERE cr.rule_id = $1 ORDER BY c.name, v.version`, [id]);
  const rules = await q(pool, `SELECT DISTINCT r.id, r.rule_no, r.name, r.output_column, v.version FROM rule_version v
    JOIN rule r ON r.id = v.rule_id
    WHERE v.depends_on @> $1::jsonb AND v.version = r.latest_version ORDER BY r.rule_no`, [JSON.stringify([{ rule_id: id }])]);
  const anyVersion = await one(pool, `SELECT count(*)::int AS n FROM rule_version WHERE depends_on @> $1::jsonb`, [JSON.stringify([{ rule_id: id }])]);
  return { contests, rules, any_version_count: anyVersion!.n as number };
}

export default async function ruleRoutes(app: FastifyInstance) {
  /** What the builder needs to know which fields a rule can use */
  app.get('/api/engine-context', async () => engineContext(pool));

  /** The versions given and everything they read, all the way down: what a rule's combined SQL, PySpark and JSON need */
  app.post('/api/rule-versions/closure', async req => {
    const deps = z.object({ deps: z.array(z.object({ rule_id: z.string().uuid(), version: z.number().int().positive() })).max(500) }).parse(req.body).deps;
    if (!deps.length) return [];
    return q(pool, `WITH RECURSIVE need(rule_id, version) AS (
        SELECT (d->>'rule_id')::uuid, (d->>'version')::int FROM jsonb_array_elements($1::jsonb) d
        UNION
        SELECT (d->>'rule_id')::uuid, (d->>'version')::int
        FROM need n JOIN rule_version v ON v.rule_id = n.rule_id AND v.version = n.version, jsonb_array_elements(v.depends_on) d
      )
      SELECT v.rule_id, r.rule_no, v.name, v.version, v.output_column, v.kind, v.definition, v.readable_text,
        v.compiled_sql, v.compiled_pyspark, v.depends_on
      FROM need n JOIN rule_version v ON v.rule_id = n.rule_id AND v.version = n.version JOIN rule r ON r.id = v.rule_id`,
    [JSON.stringify(deps)]);
  });

  app.get('/api/rules', async () => {
    const rows = await q(pool, `SELECT r.id, r.rule_no, r.name, r.output_column, r.kind, r.purpose, r.description, r.latest_version,
        r.draft IS NOT NULL AS has_draft, r.archived_at, r.updated_at,
        v.id AS latest_version_id, v.output_type, v.readable_text, v.published_at, coalesce(v.depends_on, '[]') AS depends_on,
        (SELECT count(DISTINCT cr.contest_id)::int FROM contest_rule cr WHERE cr.rule_id = r.id) AS contest_count
      FROM rule r LEFT JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version
      ORDER BY r.rule_no`);
    const stages = await libraryStages(pool);
    const usedBy = new Map<string, number>();
    rows.forEach(r => r.depends_on.forEach((d: any) => usedBy.set(d.rule_id, (usedBy.get(d.rule_id) || 0) + 1)));
    return rows.map(r => ({ ...r, stage: stages.get(r.id) ?? null, rule_count: usedBy.get(r.id) || 0 }));
  });

  app.get<{ Params: { id: string } }>('/api/rules/:id', async req => {
    const rule = await one(pool, 'SELECT * FROM rule WHERE id = $1', [req.params.id]);
    if (!rule) throw new HttpError(404, 'Rule not found');
    const versions = await q(pool, `SELECT id, version, name, output_column, kind, purpose, output_type, readable_text, note, published_at, definition_hash,
        definition, depends_on, output_values, compiled_sql, compiled_pyspark
      FROM rule_version WHERE rule_id = $1 ORDER BY version DESC`, [rule.id]);
    return { rule, versions, used_by: await usage(rule.id) };
  });

  app.post('/api/rules', async (req, reply) => {
    const body = saveBody.parse(req.body);
    await checkHeader(null, body);
    const row = await one(pool, `INSERT INTO rule (name, output_column, kind, description, draft, draft_updated_at, purpose)
      VALUES ($1, $2, $3, $4, $5, now(), $6) RETURNING id, rule_no`,
    [body.name, body.output_column, body.definition.kind, body.description, JSON.stringify(body.definition), body.purpose]);
    reply.code(201);
    return row;
  });

  /** Saves the draft and the rule's name, output and description */
  app.put<{ Params: { id: string } }>('/api/rules/:id', async req => {
    const body = saveBody.parse(req.body);
    const rule = await one(pool, 'SELECT * FROM rule WHERE id = $1', [req.params.id]);
    if (!rule) throw new HttpError(404, 'Rule not found');
    if (rule.latest_version && body.output_column !== rule.output_column)
      throw new HttpError(409, `The output column can't change after the rule is published, because contests and other rules use ${rule.output_column}`);
    await checkHeader(rule.id, body);
    await q(pool, `UPDATE rule SET name = $2, output_column = $3, kind = $4, description = $5, draft = $6, purpose = $7,
        draft_updated_at = now(), updated_at = now() WHERE id = $1`,
    [rule.id, body.name, body.output_column, body.definition.kind, body.description, JSON.stringify(body.definition), body.purpose]);
    return { ok: true };
  });

  /** Drops unpublished changes. A rule that was never published has nothing to go back to. */
  app.delete<{ Params: { id: string } }>('/api/rules/:id/draft', async req => {
    const rule = await one(pool, 'SELECT r.*, v.name AS v_name, v.description AS v_description, v.purpose AS v_purpose FROM rule r LEFT JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version WHERE r.id = $1', [req.params.id]);
    if (!rule) throw new HttpError(404, 'Rule not found');
    if (!rule.latest_version) throw new HttpError(409, 'This rule has never been published, so there is no earlier version to go back to. Delete the rule instead.');
    await q(pool, `UPDATE rule SET draft = NULL, draft_updated_at = NULL, name = $2, description = $3, purpose = $5,
        kind = (SELECT kind FROM rule_version WHERE rule_id = $1 AND version = $4), updated_at = now() WHERE id = $1`,
    [rule.id, rule.v_name, rule.v_description, rule.latest_version, rule.v_purpose]);
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { note?: string } }>('/api/rules/:id/publish', async req => {
    const note = z.string().max(500).default('').parse(req.body?.note);
    return tx(c => publishRule(c, req.params.id, note));
  });

  app.post<{ Params: { id: string }; Body: { archived: boolean } }>('/api/rules/:id/archive', async req => {
    const archived = z.boolean().parse(req.body?.archived);
    const row = await one(pool, `UPDATE rule SET archived_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
      WHERE id = $1 RETURNING id`, [req.params.id, archived]);
    if (!row) throw new HttpError(404, 'Rule not found');
    return { ok: true };
  });

  /** Only rules nothing uses can be deleted; the rest can be archived */
  app.delete<{ Params: { id: string } }>('/api/rules/:id', async req => {
    const u = await usage(req.params.id);
    if (u.contests.length || u.any_version_count) {
      const why = [u.contests.length && `${u.contests.length} contest${u.contests.length === 1 ? '' : 's'}`,
        u.any_version_count && `${u.any_version_count} published version${u.any_version_count === 1 ? '' : 's'} of other rules`].filter(Boolean).join(' and ');
      throw new HttpError(409, `Used by ${why}. Archive it instead, so nothing new can pick it.`);
    }
    const row = await one(pool, 'DELETE FROM rule WHERE id = $1 RETURNING id', [req.params.id]);
    if (!row) throw new HttpError(404, 'Rule not found');
    return { ok: true };
  });
}
