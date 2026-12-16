import type { FastifyRequest } from 'fastify';
import { businessFor, type BusinessInfo } from '@cc/contest';
import { HttpError, databases, type BusinessDb } from './db.ts';
import { market } from './market.ts';

declare module 'fastify' {
  /** Set by chooseBusiness before any handler runs */
  interface FastifyRequest {
    /** The business in the address: for /api/pamb/contests, request.business.code is PAMB */
    business: BusinessInfo;
    /** That business's database */
    db: BusinessDb;
  }
}

/**
 * The business is a variable in every route, /api/:business/contests/:id, just as the id is (D-087).
 * It's checked here, once, against the market's settings. An unknown one is refused, never guessed:
 * a save that quietly went to the wrong business would be hard to spot and harder to undo.
 */
export async function chooseBusiness(req: FastifyRequest) {
  const found = businessFor(market, (req.params as { business?: string }).business);
  if (!found) throw new HttpError(404, `Unknown business. Use ${market.businesses.map(b => b.code.toLowerCase()).join(' or ')}`);
  req.business = found;
  req.db = databases.find(d => d.business.code === found.code)!;
}
