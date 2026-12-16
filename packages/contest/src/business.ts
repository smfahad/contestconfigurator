/*
 * PAMB Malaysia has two businesses, PAMB and PBTB (D-076). Each has its own PostgreSQL schema
 * with its own contests, rules, catalogue and lists of values. This is the one list of them:
 * the API builds its routes and connections from it, and the web app its switch.
 */
export type Business = 'PAMB' | 'PBTB';
/** Whose agents a contest is for. COMMON contests cover both businesses and are kept with PAMB's. */
export type ContestScope = 'COMMON' | 'PAMB' | 'PBTB';

export interface BusinessInfo {
  code: Business;
  name: string;
  /** Which contests are found here, shown under the Contest Setup heading */
  about: string;
  /** The PostgreSQL schema, and the first part of its URLs: /pamb/contests, /api/pamb/contests */
  schema: string;
  /** What its contests can be. With only one choice, it's set for the user. */
  scopes: ContestScope[];
}
export const BUSINESSES: BusinessInfo[] = [
  { code: 'PAMB', name: 'Prudential Assurance Malaysia Berhad', about: 'Contests for PAMB only, and contests for both PAMB and PBTB.', schema: 'pamb', scopes: ['COMMON', 'PAMB'] },
  { code: 'PBTB', name: 'Prudential BSN Takaful Berhad', about: 'Contests for PBTB only. Those for both are under PAMB.', schema: 'pbtb', scopes: ['PBTB'] },
];
export const businessBySchema = (schema: string) => BUSINESSES.find(b => b.schema === schema.toLowerCase()) ?? null;

export const SCOPES: Record<ContestScope, { label: string; help: string }> = {
  COMMON: { label: 'PAMB and PBTB', help: 'agents of both businesses' },
  PAMB: { label: 'PAMB only', help: 'PBTB agents are left out' },
  PBTB: { label: 'PBTB only', help: 'PAMB agents are left out' },
};
/** The scope to save: the only choice when there is one, otherwise what was picked if it's allowed */
export const scopeFor = (b: BusinessInfo, picked: ContestScope | null | undefined): ContestScope | null =>
  b.scopes.length === 1 ? b.scopes[0] : picked && b.scopes.includes(picked) ? picked : null;

/** The agent table column that says which business an agent belongs to */
export const BUSINESS_COLUMN = 'BUSINESSUNITNAME';
