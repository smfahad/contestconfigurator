import type { Field } from './loader.ts';

/*
 * Catalogue columns the ranking contests share (D-068 to D-071). Each contest lists the ones it reads, so
 * any one of them loads on its own; columns already there are kept as they are. The names and grain are
 * assumptions for the data team to confirm (open question 20).
 */
const YN = ['Y', 'N'];
const LEVELS = ['AGENT', 'UM1', 'UM2', 'AM', 'SAM', 'GM'];

/** Agent status and business unit: the story contests check both (Active was agreed in the comments) */
export const AGENT_STATUS: Field[] = [
  { name: 'STATUS', label: 'Agent status', type: 'ENUM', values: ['ACTIVE', 'INACTIVE', 'TERMINATED'] },
  { name: 'BUSINESSUNITNAME', label: 'Business unit', type: 'ENUM', values: ['PAMB', 'PBTB'] },
];
/** Who leads whom: team totals add up by these (D-068) */
export const HIERARCHY: Field[] = [
  { name: 'UNIT_LEADER_ID', label: 'Unit leader', type: 'STRING', description: "The agent code of the agent's direct unit leader" },
  { name: 'AM_UPLINE_ID', label: 'AM upline', type: 'STRING', description: "The agent code of the agency manager whose group the agent is in" },
  { name: 'UPLINE_ID', label: 'Recruiter', type: 'STRING', description: 'The agent code of the leader who recruited the agent' },
];
export const PROMOTION: Field[] = [
  { name: 'DATE_OF_BIRTH', label: 'Date of birth', type: 'DATE' },
  { name: 'PREVIOUS_AGENT_TIER', label: 'Previous agent tier', type: 'ENUM', values: LEVELS, description: 'Tier before the latest promotion, from hierarchy history' },
  { name: 'POSITION_EFFECTIVE_DATE', label: 'Position effective date', type: 'DATE', description: 'When the current tier took effect' },
];
export const RECRUITMENT: Field[] = [
  { name: 'REJOIN_AGENT', label: 'Rejoined agent', type: 'ENUM', values: YN },
  { name: 'TOP_5_Y1Y2_WINNER_2025_FLAG', label: '2025 Top 5 Y1/Y2 winner', type: 'ENUM', values: YN },
  { name: 'VALIDATED_NEW_AGENT', label: 'Validated new agent', type: 'ENUM', values: YN, description: 'Contracted, with a 1,800 case submitted within the contract month + 1, and not rejoined' },
];
/** PAMB (insurance) figures per agent, from the metric store */
export const PAMB_STORE: Field[] = [
  { name: 'FIRST_YEAR_IPR', label: 'First-year IPR', type: 'NUMBER', description: "The agent's first-year IPR (%), PAMB, from the metric store" },
  { name: 'CURRENT_YEAR_IPR', label: 'Current-year IPR', type: 'NUMBER', description: "The agent's current-year IPR (%), PAMB, from the metric store" },
  { name: 'CASE_COUNT_1800', label: 'Case count (1,800)', type: 'NUMBER', description: "The agent's total case count at 1,800, PAMB, from the metric store" },
];
/** PAMB unit and group IPR per leader, from the metric store (D-071) */
export const PAMB_TEAM_IPR: Field[] = [
  { name: 'PAMB_DIRECT_UNIT_IPR', label: 'PAMB direct unit IPR', type: 'NUMBER', description: "The leader's direct unit first-year IPR (%), PAMB, from the metric store" },
  { name: 'PAMB_GROUP_IPR', label: 'PAMB group IPR', type: 'NUMBER', description: "The leader's group first-year IPR (%), PAMB, from the metric store" },
];
/** PBTB (takaful) and combined figures, for Presidents' Club (D-071) */
export const PBTB_STORE: Field[] = [
  { name: 'TAKAFUL_PART_A_WITH_REPRICING', label: 'Takaful TPC part A (with repricing)', type: 'NUMBER', description: 'PBTB family takaful and allocator contributions, from the metric store' },
  { name: 'TAKAFUL_PART_B_WITH_REPRICING', label: 'Takaful TPC part B (with repricing)', type: 'NUMBER', description: 'PBTB 10% of single contribution and PSA, from the metric store' },
  { name: 'PBTB_FIRST_YEAR_IPR', label: 'PBTB first-year IPR', type: 'NUMBER', description: "The agent's first-year IPR (%), PBTB" },
  { name: 'PBTB_CURRENT_YEAR_IPR', label: 'PBTB current-year IPR', type: 'NUMBER', description: "The agent's current-year IPR (%), PBTB" },
  { name: 'OVERALL_FIRST_YEAR_IPR', label: 'Overall first-year IPR', type: 'NUMBER', description: "The agent's first-year IPR (%), PAMB and PBTB together" },
  { name: 'OVERALL_CURRENT_YEAR_IPR', label: 'Overall current-year IPR', type: 'NUMBER', description: "The agent's current-year IPR (%), PAMB and PBTB together" },
  { name: 'PBTB_CASE_COUNT_1800', label: 'PBTB case count (1,800)', type: 'NUMBER', description: "The agent's total case count at 1,800, PBTB" },
  { name: 'OVERALL_CASE_COUNT_1800', label: 'Overall case count (1,800)', type: 'NUMBER', description: "The agent's total case count at 1,800, PAMB and PBTB together" },
  { name: 'PBTB_DIRECT_UNIT_IPR', label: 'PBTB direct unit IPR', type: 'NUMBER', description: "The leader's direct unit first-year IPR (%), PBTB" },
  { name: 'PBTB_GROUP_IPR', label: 'PBTB group IPR', type: 'NUMBER', description: "The leader's group first-year IPR (%), PBTB" },
];
export const IPR_BASE_METRIC: [string, string, Record<string, string>] = ['PERSISTENCY_FACT.PERSISTENCY_PREMIUM_CONTRIBUTION', 'IPR (Persistency)', { parent: 'PERSISTENCY_FACT', attribute: 'PERSISTENCY_PREMIUM_CONTRIBUTION' }];
export const VNA_BASE_METRIC: [string, string, Record<string, string>] = ['AGENT_FACT.VALIDATED_NEW_AGENT', 'Validated new agents', { parent: 'AGENT_FACT', attribute: 'VALIDATED_NEW_AGENT' }];
