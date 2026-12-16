import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, one, type Db } from '../db.ts';
import { loadCatalogue, refreshCombined } from '../library.ts';

const NAME = /^[A-Z][A-Z0-9_]*$/;
const NAME_MSG = 'Use capital letters, numbers and underscores, starting with a letter';
const tableBody = z.object({
  code: z.string().trim().regex(NAME, NAME_MSG),
  label: z.string().trim().min(1, 'Add a label'),
  physical_name: z.string().trim().min(1, 'Add the Databricks table name'),
  grain: z.string().default(''),
  role: z.enum(['AGENT', 'FACT']),
  description: z.string().default(''),
  sort_order: z.number().int().optional(),
});
const fieldBody = z.object({
  name: z.string().trim().regex(NAME, NAME_MSG),
  label: z.string().trim().min(1, 'Add a label'),
  type: z.enum(['STRING', 'NUMBER', 'DATE', 'ENUM']),
  values: z.array(z.object({ value: z.string().min(1), label: z.string().min(1) })).default([]),
  description: z.string().default(''),
  sort_order: z.number().int().optional(),
}).refine(f => f.type !== 'ENUM' || f.values.length > 0, { message: 'A list column needs at least one value', path: ['values'] });

// Published versions and drafts mention columns as "field": "NAME" and fact tables as "source": "CODE"
async function columnInUse(db: Db, name: string) {
  const pattern = `%"field": "${name}"%`;
  return one(db, `SELECT r.name FROM rule r LEFT JOIN rule_version v ON v.rule_id = r.id
    WHERE v.definition::text LIKE $1 OR r.draft::text LIKE $1 LIMIT 1`, [pattern]);
}
async function tableInUse(db: Db, code: string) {
  const pattern = `%"source": "${code}"%`;
  return one(db, `SELECT r.name FROM rule r LEFT JOIN rule_version v ON v.rule_id = r.id
    WHERE v.definition::text LIKE $1 OR r.draft::text LIKE $1 LIMIT 1`, [pattern]);
}
const unique = (e: any, what: string) => {
  if (e?.code === '23505') throw new HttpError(409, `${what} already exists`);
  throw e;
};

export default async function catalogueRoutes(app: FastifyInstance) {
  app.get('/catalogue/:business', async req => loadCatalogue(req.db.pool));

  // The stored combined code lists the agent-level columns, so it is rebuilt after any change here (D-060)
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || reply.statusCode >= 400) return;
    await refreshCombined(req.db.pool).catch(e => req.log.error(e, 'Could not refresh the stored combined code'));
  });

  app.post('/catalogue/:business/tables', async (req, reply) => {
    const { pool } = req.db;
    const b = tableBody.parse(req.body);
    // New tables and columns go to the end of the list
    const row = await one(pool, `INSERT INTO catalogue_table (code, label, physical_name, grain, role, description, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(sort_order), -1) + 1 FROM catalogue_table)) RETURNING id`,
    [b.code, b.label, b.physical_name, b.grain, b.role, b.description])
      .catch(e => unique(e, `Table ${b.code}`));
    reply.code(201);
    return row;
  });

  app.put<{ Params: { id: string } }>('/catalogue/:business/tables/:id', async req => {
    const { pool } = req.db;
    const b = tableBody.parse(req.body);
    const cur = await one(pool, 'SELECT * FROM catalogue_table WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Table not found');
    if (cur.code !== b.code || cur.role !== b.role) {
      const used = await tableInUse(pool, cur.code);
      if (used) throw new HttpError(409, `${used.name} reads ${cur.code}, so its code and role can't change`);
    }
    await one(pool, `UPDATE catalogue_table SET code = $2, label = $3, physical_name = $4, grain = $5, role = $6, description = $7,
        sort_order = coalesce($8, sort_order), updated_at = now() WHERE id = $1`,
    [cur.id, b.code, b.label, b.physical_name, b.grain, b.role, b.description, b.sort_order ?? null]).catch(e => unique(e, `Table ${b.code}`));
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/catalogue/:business/tables/:id', async req => {
    const { pool } = req.db;
    const cur = await one(pool, 'SELECT * FROM catalogue_table WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Table not found');
    const used = await tableInUse(pool, cur.code);
    if (used) throw new HttpError(409, `${used.name} reads ${cur.code}, so it can't be deleted`);
    const fields = await pool.query('SELECT name FROM catalogue_field WHERE table_id = $1', [cur.id]);
    for (const f of fields.rows) {
      const u = f.name === 'AGENT_CODE' ? null : await columnInUse(pool, f.name);
      if (u) throw new HttpError(409, `${u.name} uses ${f.name}, so the table can't be deleted`);
    }
    await pool.query('DELETE FROM catalogue_table WHERE id = $1', [cur.id]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/catalogue/:business/tables/:id/fields', async (req, reply) => {
    const { pool } = req.db;
    const b = fieldBody.parse(req.body);
    const row = await one(pool, `INSERT INTO catalogue_field (table_id, name, label, data_type, allowed_values, description, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(sort_order), -1) + 1 FROM catalogue_field WHERE table_id = $1)) RETURNING id`,
    [req.params.id, b.name, b.label, b.type, JSON.stringify(b.type === 'ENUM' ? b.values : []), b.description])
      .catch(e => unique(e, `Column ${b.name}`));
    reply.code(201);
    return row;
  });

  app.put<{ Params: { id: string } }>('/catalogue/:business/fields/:id', async req => {
    const { pool } = req.db;
    const b = fieldBody.parse(req.body);
    const cur = await one(pool, 'SELECT * FROM catalogue_field WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Column not found');
    if (cur.name !== b.name || cur.data_type !== b.type) {
      const used = await columnInUse(pool, cur.name);
      if (used) throw new HttpError(409, `${used.name} uses ${cur.name}, so its name and type can't change`);
    }
    await one(pool, `UPDATE catalogue_field SET name = $2, label = $3, data_type = $4, allowed_values = $5, description = $6,
        sort_order = coalesce($7, sort_order), updated_at = now() WHERE id = $1`,
    [cur.id, b.name, b.label, b.type, JSON.stringify(b.type === 'ENUM' ? b.values : []), b.description, b.sort_order ?? null])
      .catch(e => unique(e, `Column ${b.name}`));
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/catalogue/:business/fields/:id', async req => {
    const { pool } = req.db;
    const cur = await one(pool, 'SELECT * FROM catalogue_field WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Column not found');
    const used = await columnInUse(pool, cur.name);
    if (used) throw new HttpError(409, `${used.name} uses ${cur.name}, so it can't be deleted`);
    await pool.query('DELETE FROM catalogue_field WHERE id = $1', [cur.id]);
    return { ok: true };
  });
}
