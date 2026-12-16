import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseParticipants } from '@cc/contest';
import { HttpError, one } from '../db.ts';

/*
 * Uploads for the wizard (D-044). The browser sends the file as base64 JSON; files live in
 * contest_file. Kept behind these two endpoints so object storage can replace Postgres later.
 */

const MB = 1024 * 1024;
const KINDS = {
  LOGO: { types: ['image/jpeg', 'image/png'], max: 5 * MB, what: 'JPG or PNG' },
  BROCHURE: { types: ['application/pdf', 'image/jpeg', 'image/png'], max: 10 * MB, what: 'PDF, JPG or PNG' },
  PARTICIPANTS: { types: ['text/csv', 'application/vnd.ms-excel', 'text/plain', ''], max: 10 * MB, what: 'CSV' },
} as const;

const body = z.object({
  kind: z.enum(['LOGO', 'BROCHURE', 'PARTICIPANTS']),
  name: z.string().min(1).max(200),
  type: z.string().max(100),
  data: z.string(),
});

export default async function fileRoutes(app: FastifyInstance) {
  app.post('/files/:business', { bodyLimit: 16 * MB }, async (req, reply) => {
    const { pool } = req.db;
    const b = body.parse(req.body);
    const k = KINDS[b.kind];
    const bytes = Buffer.from(b.data, 'base64');
    const isCsv = b.kind === 'PARTICIPANTS';
    if (isCsv ? !/\.csv$/i.test(b.name) : !(k.types as readonly string[]).includes(b.type)) throw new HttpError(400, `Upload a ${k.what} file`);
    if (bytes.length > k.max) throw new HttpError(400, `The file is ${(bytes.length / MB).toFixed(1)} MB; the limit is ${k.max / MB} MB`);
    if (!bytes.length) throw new HttpError(400, 'The file is empty');

    let agentIds: string[] | null = null;
    let note = '';
    if (isCsv) {
      const p = parseParticipants(bytes.toString('utf8'));
      if (p.errors.length) throw new HttpError(422, 'The participant list has problems', { lines: p.errors });
      if (!p.ids.length) throw new HttpError(422, 'The participant list has no agent IDs');
      agentIds = p.ids;
      note = [p.duplicates && `${p.duplicates} duplicate${p.duplicates === 1 ? '' : 's'} removed`, p.blanks > 1 && `${p.blanks} blank rows skipped`].filter(Boolean).join(', ');
    }
    const row = await one(pool, `INSERT INTO contest_file (kind, name, mime, size, data, agent_ids)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name`,
    [b.kind, b.name, isCsv ? 'text/csv' : b.type, bytes.length, bytes, agentIds && JSON.stringify(agentIds)]);
    reply.code(201);
    return { id: row.id, name: row.name, count: agentIds?.length ?? null, note };
  });

  app.get<{ Params: { id: string } }>('/files/:business/:id', async (req, reply) => {
    const { pool } = req.db;
    const f = await one(pool, 'SELECT name, mime, data FROM contest_file WHERE id = $1', [req.params.id]);
    if (!f) throw new HttpError(404, 'File not found');
    reply.header('Content-Type', f.mime).header('Content-Disposition', `inline; filename="${encodeURIComponent(f.name)}"`);
    return reply.send(f.data);
  });
}
