// In-memory PostgreSQL (PGlite) on 127.0.0.1:5434, for running the app with no database installed.
// Data is lost when this stops. Point DATABASE_URL at postgres://postgres@127.0.0.1:5434/postgres.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 5434, maxConnections: 20 });
await server.start();
console.log('Mock database ready on 127.0.0.1:5434 (in memory)');

// A dropped client connection must not take the whole mock down
process.on('uncaughtException', err => console.error(`Mock database: ${err.message}`));
