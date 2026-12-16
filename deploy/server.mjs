// Runs the app as one web service for a hosted demo (Render, see deploy/README.md).
// It leaves the app's own code alone: it loads the example data if the database is empty,
// starts the API as it runs locally, serves the built web app, and passes /api to the API.
import { spawn } from 'node:child_process';
import { createReadStream, statSync } from 'node:fs';
import http from 'node:http';
import { extname, join, normalize } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB = join(ROOT, 'apps/web/dist');
const PORT = Number(process.env.PORT || 8080);
const API_PORT = Number(process.env.API_PORT || 3001);
// Optional shared sign-in for the demo, since the app has no users yet (open question 3)
const USER = process.env.DEMO_USER || 'demo';
const PASSWORD = process.env.DEMO_PASSWORD || '';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2',
};

function runTs(script) {
  return spawn(process.execPath, ['--import', 'tsx', script], {
    // The demo is Malaysia's unless MARKET says otherwise; the app itself has no default (D-085)
    cwd: ROOT, stdio: 'inherit', env: { MARKET: 'malaysia', ...process.env, API_PORT: String(API_PORT) },
  });
}

// The seed script migrates, then loads the examples only when the database is empty
const seeded = await new Promise(done => runTs('apps/api/src/scripts/seed.ts').on('exit', done));
if (seeded !== 0) process.exit(seeded ?? 1);

const api = runTs('apps/api/src/server.ts');
api.on('exit', code => process.exit(code ?? 1));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => api.kill(sig));

function signedIn(req) {
  if (!PASSWORD) return true;
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Basic' || !encoded) return false;
  const given = Buffer.from(Buffer.from(encoded, 'base64').toString());
  const expected = Buffer.from(`${USER}:${PASSWORD}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function proxy(req, res) {
  const upstream = http.request(
    { host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers },
    r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); },
  );
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'The server is still starting. Try again in a few seconds.' }));
  });
  req.pipe(upstream);
}

function serveFile(req, res) {
  const path = normalize(join(WEB, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  let file = path.startsWith(WEB) ? path : join(WEB, 'index.html');
  try { if (!statSync(file).isFile()) throw new Error(); } catch {
    // Page links like /contests/12 belong to the React router
    file = join(WEB, 'index.html');
  }
  const hashed = file.includes(`${join(WEB, 'assets')}`);
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] || 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  if (req.url === '/api/health') return proxy(req, res);
  if (!signedIn(req)) {
    res.writeHead(401, { 'www-authenticate': 'Basic realm="Contest Configurator demo"' });
    return res.end('Sign in to see the demo.');
  }
  if (req.url.startsWith('/api/')) return proxy(req, res);
  serveFile(req, res);
}).listen(PORT, '0.0.0.0', () => console.log(`Demo running on port ${PORT}`));
