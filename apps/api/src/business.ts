import type { FastifyRequest } from 'fastify';
import { businessFor } from '@cc/contest';
import { HttpError, databases, type BusinessDb } from './db.ts';
import { market } from './market.ts';

declare module 'fastify' {
  /** The database of the business this request is for, set by chooseBusiness before any handler runs */
  interface FastifyRequest { db: BusinessDb }
}

/**
 * Every call says which business it's for: /api/contests?business=pbtb (D-086). It's checked here,
 * once, against the market's settings. A missing or unknown one is refused, never guessed: a save
 * that quietly went to the wrong business would be hard to spot and harder to undo.
 */
export async function chooseBusiness(req: FastifyRequest) {
  const { business } = req.query as { business?: unknown };
  const found = businessFor(market, business);
  if (!found) {
    const choices = market.businesses.map(b => b.code.toLowerCase()).join(' or ');
    throw new HttpError(400, business === undefined ? `Add ?business= to the address: ${choices}` : `Unknown business. Use ${choices}`);
  }
  req.db = databases.find(d => d.business.code === found.code)!;
}
