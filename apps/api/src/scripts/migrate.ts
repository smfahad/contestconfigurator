import { closeDatabases, migrate } from '../db.ts';

const applied = await migrate();
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date');
await closeDatabases();
