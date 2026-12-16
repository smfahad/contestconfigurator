import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { LOV_LISTS } from '@cc/contest';
import { HttpError, one, q } from '../db.ts';

/* Lists of values (D-026). Codes never change once created; labels, order and active can. */

const attrs = z.object({ parent: z.string().trim().optional(), attribute: z.string().trim().optional(), help: z.string().optional() }).default({});
const createBody = z.object({
  list_code: z.string().refine(l => l in LOV_LISTS, 'Unknown list'),
  code: z.string().trim().min(1, 'Enter a code').max(80),
  label: z.string().trim().min(1, 'Enter a label').max(120),
  attrs,
});
const updateBody = z.object({
  label: z.string().trim().min(1, 'Enter a label').max(120),
  sort_order: z.number().int(),
  active: z.boolean(),
  attrs,
});

// Base metrics are saved as PARENT.ATTRIBUTE, so the code follows from the two parts (D-028)
function baseMetricCode(a: z.infer<typeof attrs>) {
  if (!a.parent || !a.attribute) throw new HttpError(400, 'A base metric needs a parent and an attribute');
  if (!/^[A-Za-z0-9_]+$/.test(a.parent) || !/^[A-Za-z0-9_]+$/.test(a.attribute)) throw new HttpError(400, 'Parent and attribute: use letters, numbers and _ only');
  return `${a.parent.toUpperCase()}.${a.attribute.toUpperCase()}`;
}

export default async function lovRoutes(app: FastifyInstance) {
  app.get('/lovs/:business', async req => {
    const { pool } = req.db;
    const rows = await q(pool, 'SELECT id, list_code, code, label, sort_order, active, attrs FROM lov ORDER BY list_code, sort_order, label');
    const lists: Record<string, any[]> = Object.fromEntries(Object.keys(LOV_LISTS).map(k => [k, []]));
    rows.forEach(r => (lists[r.list_code] ||= []).push(r));
    return { lists };
  });

  app.post('/lovs/:business', async (req, reply) => {
    const { pool } = req.db;
    const b = createBody.parse(req.body);
    const code = b.list_code === 'BASE_METRIC' ? baseMetricCode(b.attrs) : b.code.toUpperCase().replace(/\s+/g, '_');
    const row = await one(pool, `INSERT INTO lov (list_code, code, label, attrs, sort_order)
      VALUES ($1, $2, $3, $4, (SELECT coalesce(max(sort_order), 0) + 1 FROM lov WHERE list_code = $1)) RETURNING id`,
    [b.list_code, code, b.label, JSON.stringify(b.attrs)]).catch(e => {
      if (e.code === '23505') throw new HttpError(409, `${code} is already in this list`);
      throw e;
    });
    reply.code(201);
    return row;
  });

  app.put<{ Params: { id: string } }>('/lovs/:business/:id', async req => {
    const { pool } = req.db;
    const b = updateBody.parse(req.body);
    const cur = await one(pool, 'SELECT * FROM lov WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Value not found');
    // The parent and attribute make up a base metric's code, so they can't change after creation
    const a = cur.list_code === 'BASE_METRIC' ? { ...b.attrs, parent: cur.attrs.parent, attribute: cur.attrs.attribute } : b.attrs;
    await q(pool, 'UPDATE lov SET label = $2, sort_order = $3, active = $4, attrs = $5, updated_at = now() WHERE id = $1',
      [cur.id, b.label, b.sort_order, b.active, JSON.stringify(a)]);
    return { ok: true };
  });

  /** Only values no contest uses can be deleted; others can be deactivated */
  app.delete<{ Params: { id: string } }>('/lovs/:business/:id', async req => {
    const { pool } = req.db;
    const cur = await one(pool, 'SELECT * FROM lov WHERE id = $1', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Value not found');
    const used = await one(pool, `SELECT name, bulletin_number FROM contest WHERE config::text LIKE $1 LIMIT 1`, [`%"${cur.code}"%`]);
    if (used) throw new HttpError(409, `${used.bulletin_number || used.name || 'A contest'} uses ${cur.label}. Make it inactive instead.`);
    await q(pool, 'DELETE FROM lov WHERE id = $1', [cur.id]);
    return { ok: true };
  });
}
