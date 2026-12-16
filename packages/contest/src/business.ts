/*
 * A market (for example Malaysia) has one or more businesses, each with its own PostgreSQL schema
 * holding its own contests, rules, catalogue and lists of values (D-076). The same code runs in
 * every market: the businesses come from the market's settings file (D-085, markets/README.md),
 * so nothing here or in the apps names one.
 */

/** Whose agents a contest is for: a business's code, or COMMON for every business in the market */
export type ContestScope = string;
export const COMMON = 'COMMON';

export interface BusinessInfo {
  /** Short name on screen. In lower case it's the first part of its addresses: /pamb/contests (D-087). */
  code: string;
  name: string;
  /** What its contests can be. With only one choice, it's set for the user. */
  scopes: ContestScope[];
  /** The agent table column and value that pick out its agents */
  agents: { column: string; value: string } | null;
}
/** What the web app gets from GET /api/market */
export interface Market {
  name: string;
  businesses: BusinessInfo[];
}
/** The server's copy also has the schemas and time zone, which the browser doesn't need */
export interface MarketSettings extends Market {
  time_zone: string;
  businesses: (BusinessInfo & { schema: string })[];
}

// The web app's server already uses these as the first part of an address
const RESERVED = ['API', 'ASSETS'];

/** Reads a market's settings file, and says everything that's wrong with it at once */
export function readMarket(raw: any): MarketSettings {
  const errors: string[] = [];
  const list: any[] = Array.isArray(raw?.businesses) ? raw.businesses : [];
  if (!raw?.name) errors.push('name is missing');
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: raw?.time_zone || 'missing' }); } catch { errors.push('time_zone must be a time zone such as Asia/Kuala_Lumpur'); }
  if (!list.length) errors.push('businesses needs at least one business');
  if (list.filter(b => b?.keeps_common).length > 1) errors.push('only one business can have keeps_common');
  list.forEach((b, i) => {
    const who = b?.code || `business ${i + 1}`;
    // These go into SQL as they are, so only plain names are allowed
    if (!/^[A-Z][A-Z0-9_]*$/.test(b?.code ?? '') || [COMMON, ...RESERVED].includes(b.code)) errors.push(`${who}: code must be capitals, numbers and _, and not ${[COMMON, ...RESERVED].join(', ')}`);
    if (!b?.name) errors.push(`${who}: name is missing`);
    if (!/^[a-z][a-z0-9_]*$/.test(b?.schema ?? '') || /^(public|shared|pg_.*|information_schema)$/.test(b.schema)) errors.push(`${who}: schema must be lower case letters, numbers and _, and not public or shared`);
    if (b?.agents ? !(/^[A-Za-z_]\w*$/.test(b.agents.column ?? '') && b.agents.value) : list.length > 1) errors.push(`${who}: agents needs a column and a value, because there is more than one business`);
  });
  for (const k of ['code', 'schema']) if (new Set(list.map(b => b?.[k])).size < list.length) errors.push(`two businesses have the same ${k}`);
  if (errors.length) throw new Error(errors.join('; '));
  return {
    name: raw.name, time_zone: raw.time_zone,
    businesses: list.map(b => ({
      code: b.code, name: b.name, schema: b.schema, agents: b.agents ?? null,
      scopes: b.keeps_common && list.length > 1 ? [COMMON, b.code] : [b.code],
    })),
  };
}

/** The part of the settings the browser gets */
export const publicMarket = (m: MarketSettings): Market =>
  ({ name: m.name, businesses: m.businesses.map(({ schema: _, ...b }) => b) });

/** The business that keeps contests for every business, or the first. The app opens in it. */
export const homeBusiness = <B extends BusinessInfo>(m: { businesses: B[] }): B =>
  m.businesses.find(b => b.scopes.includes(COMMON)) ?? m.businesses[0];
/** The business an address names, in any case, or null when the market has no such business */
export const businessFor = (m: Market, value: unknown): BusinessInfo | null =>
  (typeof value === 'string' && m.businesses.find(b => b.code === value.toUpperCase())) || null;

const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
/** How a scope reads on screen and in the pipeline script */
export function scopeText(m: Market, scope: ContestScope): { label: string; help: string } {
  const codes = m.businesses.map(b => b.code);
  if (scope === COMMON) return { label: listed(codes), help: `agents of ${codes.length === 2 ? 'both' : 'all'} businesses` };
  if (codes.length === 1) return { label: scope, help: 'every agent' };
  return { label: `${scope} only`, help: `${listed(codes.filter(c => c !== scope))} agents are left out` };
}
/** The scope to save: the only choice when there is one, otherwise what was picked if it's allowed */
export const scopeFor = (b: BusinessInfo, picked: ContestScope | null | undefined): ContestScope | null =>
  b.scopes.length === 1 ? b.scopes[0] : picked && b.scopes.includes(picked) ? picked : null;
