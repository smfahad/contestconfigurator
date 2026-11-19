import Fastify from 'fastify';
import { ZodError } from 'zod';
import { HttpError, migrate, pool } from './db.ts';
import catalogueRoutes from './routes/catalogue.ts';
import contestRoutes from './routes/contests.ts';
import fileRoutes from './routes/files.ts';
import lovRoutes from './routes/lovs.ts';
import ruleRoutes from './routes/rules.ts';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message, ...err.extra });
  if (err instanceof ZodError) return reply.code(400).send({ error: err.issues.map(i => i.message).join('; ') });
  app.log.error(err);
  return reply.code(500).send({ error: 'Something went wrong on the server' });
});

app.get('/api/health', async () => {
  await pool.query('SELECT 1');
  // Render sets RENDER_GIT_COMMIT, so the running build can be checked without signing in to the demo
  return { ok: true, commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? null };
});
await app.register(catalogueRoutes);
await app.register(ruleRoutes);
await app.register(contestRoutes);
await app.register(lovRoutes);
await app.register(fileRoutes);

const applied = await migrate();
if (applied.length) app.log.info(`Applied migrations: ${applied.join(', ')}`);
await app.listen({ port: Number(process.env.API_PORT || 3001), host: '127.0.0.1' });
