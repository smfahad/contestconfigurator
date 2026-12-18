/*
 * A market (for example Malaysia) has one or more businesses. Each has its own PostgreSQL schema
 * holding its own contests, rules, catalogue and lists of values, and nothing is shared between them
 * (D-076, D-089). Contests for agents of several businesses are a business of their own, with their
 * own schema, only in markets that want one. The same code runs in every market: the businesses come
 * from the market's settings file (D-085, markets/README.md), so nothing here or in the apps names one.
 */

export interface BusinessInfo {
  /** In lower case it's how addresses name it: /contests/pamb (D-088) */
  code: string;
  /** What the switch and page labels show. The code, unless the settings give one. */
  label: string;
  name: string;
  /** The agent table column and value that pick out its agents. Null means every agent. */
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

/** Reads a market's settings file, and says everything that's wrong with it at once */
export function readMarket(raw: any): MarketSettings {
  const errors: string[] = [];
  const list: any[] = Array.isArray(raw?.businesses) ? raw.businesses : [];
  if (!raw?.name) errors.push('name is missing');
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: raw?.time_zone || 'missing' }); } catch { errors.push('time_zone must be a time zone such as Asia/Kuala_Lumpur'); }
  if (!list.length) errors.push('businesses needs at least one business');
  list.forEach((b, i) => {
    const who = b?.code || `business ${i + 1}`;
    // These go into SQL and addresses as they are, so only plain names are allowed
    if (!/^[A-Z][A-Z0-9_]*$/.test(b?.code ?? '')) errors.push(`${who}: code must be capitals, numbers and _`);
    if (!b?.name) errors.push(`${who}: name is missing`);
    if (b?.label !== undefined && !(typeof b.label === 'string' && b.label.trim())) errors.push(`${who}: label must be some text, or left out`);
    if (!/^[a-z][a-z0-9_]*$/.test(b?.schema ?? '') || /^(public|shared|pg_.*|information_schema)$/.test(b.schema)) errors.push(`${who}: schema must be lower case letters, numbers and _, and not public or shared`);
    if (b?.agents && !(/^[A-Za-z_]\w*$/.test(b.agents.column ?? '') && b.agents.value)) errors.push(`${who}: agents needs a column and a value`);
  });
  // A business without agents has every agent. With several businesses, only one can be like that:
  // the one for contests that cover them all. Any more is a business whose filter was forgotten.
  const everyone = list.filter(b => !b?.agents);
  if (list.length > 1 && everyone.length > 1) errors.push(`only one business can leave out agents (it covers every agent), but ${everyone.map(b => b?.code).join(', ')} do`);
  for (const k of ['code', 'schema']) if (new Set(list.map(b => b?.[k])).size < list.length) errors.push(`two businesses have the same ${k}`);
  if (errors.length) throw new Error(errors.join('; '));
  return {
    name: raw.name, time_zone: raw.time_zone,
    businesses: list.map(b => ({ code: b.code, label: b.label?.trim() || b.code, name: b.name, schema: b.schema, agents: b.agents ?? null })),
  };
}

/** The part of the settings the browser gets */
export const publicMarket = (m: MarketSettings): Market =>
  ({ name: m.name, businesses: m.businesses.map(({ schema: _, ...b }) => b) });

/** The first business in the settings. The app opens in it. */
export const homeBusiness = <B extends BusinessInfo>(m: { businesses: B[] }): B => m.businesses[0];
/** The business an address names, in any case, or null when the market has no such business */
export const businessFor = (m: Market, value: unknown): BusinessInfo | null =>
  (typeof value === 'string' && m.businesses.find(b => b.code === value.toUpperCase())) || null;
