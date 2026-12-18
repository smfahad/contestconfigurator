import { sampleCatalogue, sampleRules } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, ruleRefs, type ContestConfig } from '@cc/contest';
import { checkMarket, closeDatabases, databases, homeDb, migrate, one, q } from '../db.ts';
import { moveContests } from './move-contests.ts';
import { home, market, marketId } from '../market.ts';
import { copyCatalogue } from './copy-catalogue.ts';
import { publishRule, refreshCombined } from '../library.ts';
import { loadMdrtSeries2027 } from './contests/mdrt-series-2027.ts';
import { loadPresidentsClub } from './contests/presidents-club-2027.ts';
import { loadPrumda } from './contests/prumda-2027.ts';
import { loadPwp } from './contests/pwp-2027.ts';
import { loadRaap } from './contests/raap-2026.ts';
import { loadTopAchievers } from './contests/top-achievers-2026.ts';

/*
 * Loads example data: the catalogue, lists of values, the rules from Contest Column.xlsx (each
 * complete, D-066), and an MDRT 2026 contest filled in through every wizard step. In
 * Malaysia, then the contests built from its user stories (scripts/contests), with their catalogue
 * additions and rules. All of that goes to the home business, except the contests for both businesses,
 * which move to the business for both with copies of their rules (D-089). Any other business starts
 * with a copy of the catalogue and lists, and no rules or contests (D-076).
 *   npm run db:seed    only when the database is empty
 *   npm run db:reset   wipes everything first
 */

const { pool, tx } = homeDb;
const reset = process.argv.includes('--reset');
if (reset) {
  await checkMarket(pool);
  await pool.query(`DROP SCHEMA IF EXISTS ${market.businesses.map(b => b.schema).join(', ')}, shared, public CASCADE; CREATE SCHEMA public;`);
  console.log('Wiped the database');
}
await migrate();

const existing = await one(pool, 'SELECT (SELECT count(*) FROM catalogue_table) + (SELECT count(*) FROM rule) AS n');
if (Number(existing.n) > 0) {
  console.log('The database already has data, so nothing was seeded. Use `npm run db:reset` to start again.');
  await closeDatabases();
  process.exit(0);
}

// Help text for the reward options is Claude's draft from the option names, awaiting review (D-040)
const LOVS: Record<string, [string, string, Record<string, string>?][]> = {
  AGENT_LEVEL: [['UM1', 'UM1'], ['UM2', 'UM2'], ['AM', 'AM'], ['SAM', 'SAM'], ['AGENT', 'Agent'], ['GM', 'GM']],
  BASE_METRIC: [
    ['PRODUCTION_FACT.FYP', 'FYP', { parent: 'PRODUCTION_FACT', attribute: 'FYP' }],
    ['MDRT_FYC_FACT.FYC', 'FYC', { parent: 'MDRT_FYC_FACT', attribute: 'FYC' }],
    ['METRIC_STORE.TPC_WITH_REPRICING', 'TPC (With Repricing)', { parent: 'METRIC_STORE', attribute: 'TPC_WITH_REPRICING' }],
    ['METRIC_STORE.TPC_WITHOUT_REPRICING', 'TPC (Without Repricing)', { parent: 'METRIC_STORE', attribute: 'TPC_WITHOUT_REPRICING' }],
    ['INCOME_FACT.QUALIFYING_INCOME', 'Total Income', { parent: 'INCOME_FACT', attribute: 'QUALIFYING_INCOME' }],
  ],
  REWARD_TYPE: [['DIGITAL_RECOGNITION', 'Digital Recognition']],
  REWARD_RESOLUTION: [
    ['ADD_ALL_REWARDS', 'Add All Rewards', { help: 'The agent gets the rewards of every milestone they reach.' }],
    ['HIGHEST_REWARD_WINS', 'Highest Reward Wins', { help: 'Of the rewards earned, only the one with the highest value is given.' }],
    ['HIGHEST_TIER_WINS', 'Highest Tier Wins', { help: 'Only the rewards of the top-priority milestone reached are given.' }],
    ['FIRST_QUALIFIED_ROUTE', 'First Qualified Route', { help: 'The first route (in order) the agent qualifies through counts; later routes are ignored.' }],
    ['BEST_ROUTE', 'Best Route', { help: 'Of the routes the agent qualifies through, the one with the best result counts.' }],
    ['NO_VALUE_DISPLAY', 'No Value Display', { help: 'The reward is given, but no value is shown to the agent.' }],
  ],
  REWARD_CAP_INSTANCE: [
    ['PER_POLICY', 'Per Policy', { help: 'The cap applies to each policy separately.' }],
    ['PER_PARTICIPANT', 'Per Participant', { help: 'The cap applies to each agent.' }],
    ['PER_ROUTE', 'Per Route', { help: 'The cap applies to each qualifying route.' }],
    ['PER_AWARD', 'Per Award', { help: 'The cap applies to each reward.' }],
    ['PER_CONTEST', 'Per Contest', { help: 'The cap applies across the whole contest, for all agents together.' }],
    ['TOTAL', 'Total', { help: 'The cap applies to the overall total. (Difference from Per Contest to be confirmed.)' }],
  ],
  RECURRENCE: [
    ['ONCE', 'Once', { help: 'Given at most once in the contest.' }],
    ['MULTIPLE', 'Multiple', { help: 'Can be earned more than once, up to the cap.' }],
    ['EVERY_MONTH', 'Every Month', { help: 'Checked and given once each month.' }],
    ['EVERY_QUARTER', 'Every Quarter', { help: 'Checked and given once each quarter.' }],
    ['EVERY_YEAR', 'Every Year', { help: 'Checked and given once each year.' }],
    ['EVERY_ACTIVE_AGENT', 'Every Active Agent', { help: 'Given to every active agent who qualifies. (To be confirmed.)' }],
  ],
  TOTAL_REWARDS: [
    ['HIGHEST', 'Highest (applicable)', { help: 'Only the highest applicable reward across reward definitions is given or shown.' }],
    ['AGGREGATE', 'Aggregate (applicable)', { help: 'All applicable rewards are added together.' }],
    ['NO_VALUE_DISPLAY', 'No Value Display', { help: 'No total is shown.' }],
  ],
};

await tx(async c => {
  for (const [ti, t] of sampleCatalogue().tables.entries()) {
    const row = await one(c, `INSERT INTO catalogue_table (code, label, physical_name, grain, role, description, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [t.code, t.label, t.physical_name, t.grain || '', t.role, t.description || '', ti]);
    for (const [fi, f] of t.fields.entries())
      await q(c, `INSERT INTO catalogue_field (table_id, name, label, data_type, allowed_values, description, sort_order)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [row.id, f.name, f.label, f.type, JSON.stringify(f.values || []), f.description || '', fi]);
  }

  for (const [list, items] of Object.entries(LOVS))
    for (const [i, [code, label, attrs]] of items.entries())
      await q(c, 'INSERT INTO lov (list_code, code, label, sort_order, attrs) VALUES ($1, $2, $3, $4, $5)', [list, code, label, i + 1, JSON.stringify(attrs || {})]);

  const pinned = new Map<string, { rule_id: string; rule_version_id: string }>();
  for (const s of sampleRules()) {
    const r = await one(c, `INSERT INTO rule (name, output_column, kind, description, draft, draft_updated_at, purpose)
      VALUES ($1, $2, $3, $4, $5, now(), $6) RETURNING id`,
    [s.header.name, s.header.output_column, s.definition.kind, s.header.description, JSON.stringify(s.definition), s.purpose]);
    const v = await publishRule(c, r.id, 'Example data');
    pinned.set(s.header.output_column, { rule_id: r.id, rule_version_id: v.id! });
  }
  const ref = (output: string) => pinned.get(output)!;

  // MDRT 2026, built the way docs/screens.md describes, with the thresholds from the spreadsheet
  const rookie = newId(), nonRookie = newId(), both = [rookie, nonRookie];
  const metric = (base: string, name: string, rule: string) => ({ id: newId(), base_metric: base, derived_name: name, rule: ref(rule), segment_ids: both });
  const milestone = (priority: number, name: string, fyp: number, fyc: number, income: number) => ({
    id: newId(), priority, name,
    // Each route uses the story's complete rule for that tier and metric, e.g. TOT_FYP_RULE (D-065)
    routes: ([['Derived FYP', fyp, 'FYP'], ['Derived FYC', fyc, 'FYC'], ['Derived Total Income', income, 'INCOME']] as const).map(([m, value, part]) =>
      ({ ...emptyRoute(), segment_ids: both, derived_names: [m], value, rule: ref(`${name}_${part}`) })),
  });
  const milestones = [
    milestone(1, 'TOT', 2390400, 796800, 1380600),
    milestone(2, 'COT', 1195200, 398400, 690300),
    milestone(3, 'MDRT', 398400, 132800, 230100),
  ];
  const config: ContestConfig = {
    segments: [
      { id: nonRookie, name: 'Non-Rookie Agent', levels: ['ALL'], as_on_date: '2026-12-31', agent_rule: ref('NON_ROOKIE'), participants: null },
      { id: rookie, name: 'Rookie Agent', levels: ['ALL'], as_on_date: '2026-12-31', agent_rule: ref('ROOKIE_AGENT'), participants: null },
    ],
    metrics: [
      metric('PRODUCTION_FACT.FYP', 'Derived FYP', 'DERIVED_FYP'),
      metric('MDRT_FYC_FACT.FYC', 'Derived FYC', 'DERIVED_FYC'),
      metric('INCOME_FACT.QUALIFYING_INCOME', 'Derived Total Income', 'DERIVED_INCOME'),
      metric('METRIC_STORE.TPC_WITH_REPRICING', 'Derived TPC (With Repricing)', 'DERIVED_TPC_WITH_REPRICING'),
      metric('METRIC_STORE.TPC_WITHOUT_REPRICING', 'Derived TPC (Without Repricing)', 'DERIVED_TPC_WITHOUT_REPRICING'),
    ],
    gates: [{ id: newId(), segment_ids: both, criteria_name: 'Minimum TPC', rule: ref('MINIMUM_TPC') }],
    reward_definitions: [{ id: newId(), milestones }],
    // One reward: the rule gives each agent's highest milestone, TOT, COT, MDRT or NOT QUALIFIED (D-065)
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'MDRT Status Level', resolution: 'HIGHEST_TIER_WINS',
      cap_value: 1, cap_instance: 'PER_PARTICIPANT', recurrence: 'ONCE', rule: ref('FINAL_MILESTONE') },
    total_rewards: 'HIGHEST',
    content: { logo: null, brochure: null, notes: 'Example contest built from Contest Column.xlsx.' },
  };
  const contest = await one(c, `INSERT INTO contest (bulletin_number, name, start_date, end_date, visible_until, submission_different, config)
    VALUES ('765', 'MDRT 2026', '2026-01-01', '2026-12-31', '2027-03-31', false, $1) RETURNING id`, [JSON.stringify(config)]);
  for (const { usage, ref: r } of ruleRefs(config))
    await q(c, 'INSERT INTO contest_rule (contest_id, usage, rule_id, rule_version_id) VALUES ($1, $2, $3, $4)', [contest.id, usage, r.rule_id, r.rule_version_id]);

  if (marketId === 'malaysia') {
    // Contests built from the user stories in docs/contests-user-stories
    await loadPwp(c);
    await loadPrumda(c);
    // Top Achievers' Top 5 MDRT Builder reads the MDRT Series' final milestone, so that loads first (D-075)
    await loadMdrtSeries2027(c);
    await loadTopAchievers(c);
    await loadRaap(c);
    await loadPresidentsClub(c);
    // Their catalogue additions change how earlier rules' combined code reads the agent tables
    await refreshCombined(c);
    // Their stories cover PAMB and PBTB agents, so they go to the business for both, with their rules (D-089)
    const both = market.businesses.find(b => !b.agents && b !== home);
    const ids = (await q(c, "SELECT id FROM contest WHERE bulletin_number IN ('PRUMDA_2027', 'PWP_2027', 'PC_2027')")).map(r => r.id);
    if (both) await moveContests(c, home.schema, both.schema, ids);
  }
});
const others = databases.filter(d => d !== homeDb);
for (const d of others) await d.tx(copyCatalogue);

const extra = marketId === 'malaysia' ? ", plus PWP 2027, PRUMDA 2027, Top Achievers 2026, RAAP 2026, Presidents' Club 2027 and the 2027 MDRT Series" : '';
console.log(`Seeded ${home.code} with the catalogue, lists of values, ${sampleRules().length} rules and the MDRT 2026 contest${extra}.`);
others.forEach(d => console.log(`${d.business.code} has a copy of the catalogue and lists.`));
await closeDatabases();
