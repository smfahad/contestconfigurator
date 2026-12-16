import Fastify from 'fastify';
import { ZodError } from 'zod';
import { publicMarket } from '@cc/contest';
import { chooseBusiness } from './business.ts';
import { HttpError, homeDb, migrate } from './db.ts';
import { market } from './market.ts';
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
  await homeDb.pool.query('SELECT 1');
  // Render sets RENDER_GIT_COMMIT, so the running build can be checked without signing in to the demo
  return { ok: true, commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? null };
});
// The web app builds its switch, labels and addresses from this, so one build works in every market (D-085)
app.get('/api/market', async () => publicMarket(market));
// The same routes in every market, each with the business as a variable after the module's name. chooseBusiness
// turns it into request.business and that business's database before any of them run (D-088).
await app.register(async api => {
  api.addHook('onRequest', chooseBusiness);
  for (const routes of [catalogueRoutes, ruleRoutes, contestRoutes, lovRoutes, fileRoutes]) await api.register(routes);
}, { prefix: '/api' });

const applied = await migrate();
if (applied.length) app.log.info(`Applied migrations: ${applied.join(', ')}`);
await app.listen({ port: Number(process.env.API_PORT || 3001), host: '127.0.0.1' });
