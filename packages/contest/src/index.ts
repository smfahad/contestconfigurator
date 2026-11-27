/*
 * The contest configuration the wizard edits and the pipeline reads (docs/screens.md).
 * Overview fields are contest columns; everything else lives in contest.config (jsonb).
 * Both the API (on submit) and the web app (on Next) validate with this module.
 */

export type Purpose = 'ELIGIBILITY' | 'DERIVATION' | 'MILESTONE' | 'REWARD' | 'GENERAL';

/** A pinned published rule version */
export interface RuleRef { rule_id: string; rule_version_id: string }
export interface FileRef { id: string; name: string; count?: number | null }

export interface Segment {
  id: string;
  name: string;
  /** Codes from AGENT_LEVEL, or ['ALL'] for every level including future ones */
  levels: string[];
  as_on_date: string | null;
  agent_rule: RuleRef | null;
  participants: FileRef | null;
}
export interface Metric {
  id: string;
  /** A BASE_METRIC code: PARENT.ATTRIBUTE */
  base_metric: string | null;
  derived_name: string;
  rule: RuleRef | null;
  segment_ids: string[];
}
export interface Gate { id: string; segment_ids: string[]; criteria_name: string; rule: RuleRef | null }
export interface Route { id: string; segment_ids: string[]; derived_names: string[]; value: number | null; rule: RuleRef | null }
export interface Reward {
  id: string;
  /** The milestone that earns it, from any reward definition (D-064). Empty: only the reward rule decides. */
  milestone_id: string | null;
  type: string | null;
  object_value: string;
  resolution: string | null;
  cap_value: number | null;
  cap_instance: string | null;
  recurrence: string | null;
  /** Optional extra Yes / No condition, or the only one when no milestone is picked */
  rule: RuleRef | null;
}
export interface Milestone { id: string; priority: number | null; name: string; routes: Route[] }
export interface RewardDefinition { id: string; milestones: Milestone[] }
export interface ContestConfig {
  segments: Segment[];
  metrics: Metric[];
  gates: Gate[];
  reward_definitions: RewardDefinition[];
  /** One list for the whole contest, shared by every reward definition (D-062) */
  rewards: Reward[];
  total_rewards: string | null;
  content: { logo: FileRef | null; brochure: FileRef | null; notes: string };
}
export interface ContestOverview {
  bulletin_number: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  visible_until: string | null;
  submission_different: boolean | null;
  submission_start_date: string | null;
  submission_end_date: string | null;
}
export interface ContestDoc extends ContestOverview { config: ContestConfig }

export type StatusCode = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED';
export type Tab = 'DRAFT' | 'PENDING_APPROVAL' | 'SCHEDULED' | 'ONGOING' | 'ENDED';
export const TABS: [Tab, string][] = [['DRAFT', 'Draft'], ['PENDING_APPROVAL', 'Pending Approval'], ['SCHEDULED', 'Scheduled'], ['ONGOING', 'Ongoing'], ['ENDED', 'Ended']];

export type StepKey = 'overview' | 'eligibility' | 'metrics' | 'rewards' | 'preview' | 'content';
export const STEPS: { key: StepKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'eligibility', label: 'Agent Eligibility' },
  { key: 'metrics', label: 'Metrics Derivation' },
  { key: 'rewards', label: 'Rewards Qualification' },
  { key: 'preview', label: 'Preview Milestones Display' },
  { key: 'content', label: 'Content' },
];

/** The lists of values the wizard uses. BASE_METRIC codes are PARENT.ATTRIBUTE (D-028). */
export const LOV_LISTS: Record<string, { label: string; usedBy: string; parentChild?: boolean }> = {
  AGENT_LEVEL: { label: 'Agent level', usedBy: 'Agent Eligibility · Agent Level' },
  BASE_METRIC: { label: 'Base metric', usedBy: 'Metrics Derivation · Base Metrics', parentChild: true },
  REWARD_TYPE: { label: 'Reward type', usedBy: 'Rewards · Reward Type' },
  REWARD_RESOLUTION: { label: 'Reward resolution', usedBy: 'Rewards · Reward Resolution' },
  REWARD_CAP_INSTANCE: { label: 'Reward cap instance', usedBy: 'Rewards · Reward Cap Instance' },
  RECURRENCE: { label: 'Recurrence', usedBy: 'Rewards · Recurrence' },
  TOTAL_REWARDS: { label: 'Total rewards', usedBy: 'Rewards · Total Rewards' },
};

export const BULLETIN_PATTERN = /^[A-Za-z0-9_-]+$/;
export const NOTES_MAX = 200;

export const newId = () => Math.random().toString(36).slice(2, 10);

/* ---------- Building blocks ---------- */
export const emptySegment = (): Segment => ({ id: newId(), name: '', levels: [], as_on_date: null, agent_rule: null, participants: null });
export const emptyMetric = (): Metric => ({ id: newId(), base_metric: null, derived_name: '', rule: null, segment_ids: [] });
export const emptyGate = (): Gate => ({ id: newId(), segment_ids: [], criteria_name: '', rule: null });
export const emptyRoute = (): Route => ({ id: newId(), segment_ids: [], derived_names: [], value: null, rule: null });
export const emptyReward = (): Reward => ({ id: newId(), milestone_id: null, type: null, object_value: '', resolution: null, cap_value: null, cap_instance: null, recurrence: null, rule: null });
export const emptyMilestone = (priority: number | null = null): Milestone => ({ id: newId(), priority, name: '', routes: [emptyRoute()] });
export const emptyDefinition = (): RewardDefinition => ({ id: newId(), milestones: [emptyMilestone(1)] });
export function emptyConfig(): ContestConfig {
  return {
    segments: [emptySegment()], metrics: [emptyMetric()], gates: [], reward_definitions: [emptyDefinition()],
    rewards: [emptyReward()], total_rewards: null, content: { logo: null, brochure: null, notes: '' },
  };
}
export function emptyDoc(): ContestDoc {
  return {
    bulletin_number: '', name: '', start_date: null, end_date: null, visible_until: null,
    submission_different: null, submission_start_date: null, submission_end_date: null, config: emptyConfig(),
  };
}
/** Fills anything missing, so older or partial drafts load safely */
export function normaliseConfig(c: Partial<ContestConfig> | null | undefined): ContestConfig {
  const e = emptyConfig();
  // Rewards used to sit on each milestone. They move, ids and all, to the contest's one list (D-062),
  // and keep the milestone they came from as the one that earns them (D-064)
  const moved: Reward[] = [];
  const reward_definitions = (c?.reward_definitions ?? e.reward_definitions).map(d => ({
    ...d,
    milestones: d.milestones.map(m => {
      const { rewards, ...rest } = m as Milestone & { rewards?: Reward[] };
      if (rewards) moved.push(...rewards.map(w => ({ ...w, milestone_id: m.id })));
      return rest;
    }),
  }));
  return {
    segments: c?.segments ?? e.segments,
    metrics: c?.metrics ?? e.metrics,
    gates: c?.gates ?? [],
    reward_definitions,
    rewards: c ? [...(c.rewards ?? []), ...moved].map(w => ({ ...w, milestone_id: w.milestone_id ?? null })) : e.rewards,
    total_rewards: c?.total_rewards ?? null,
    content: { ...e.content, ...(c?.content || {}) },
  };
}

/* ---------- Helpers ---------- */
/** Derived metric names in card order, once each */
export const derivedNames = (c: ContestConfig) => [...new Set(c.metrics.map(m => m.derived_name.trim()).filter(Boolean))];
/** "Derived TPC (Without Repricing)" → DERIVED_TPC_WITHOUT_REPRICING, the column the pipeline writes */
export const derivedColumn = (name: string) => name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'DERIVED_METRIC';

/** Every rule the contest pins, with where it's used (kept in contest_rule for usage checks) */
export function ruleRefs(c: ContestConfig): { usage: string; ref: RuleRef }[] {
  const out: { usage: string; ref: RuleRef }[] = [];
  const add = (usage: string, ref: RuleRef | null) => { if (ref) out.push({ usage, ref }); };
  c.segments.forEach(s => add(`segment:${s.id}`, s.agent_rule));
  c.metrics.forEach(m => add(`metric:${m.id}`, m.rule));
  c.gates.forEach(g => add(`gate:${g.id}`, g.rule));
  c.reward_definitions.forEach(d => d.milestones.forEach(m => m.routes.forEach(r => add(`route:${r.id}`, r.rule))));
  c.rewards.forEach(w => add(`reward:${w.id}`, w.rule));
  return out;
}

/**
 * Moves every rule a contest uses to the version given for that rule, where it differs.
 * Used to keep draft contests on the latest versions when rules are republished (D-060).
 */
export function withLatestRules(c: ContestConfig, latest: Map<string, string>): { config: ContestConfig; moved: number } {
  const config = structuredClone(c);
  let moved = 0;
  for (const { ref } of ruleRefs(config)) {
    const to = latest.get(ref.rule_id);
    if (to && ref.rule_version_id !== to) { ref.rule_version_id = to; moved++; }
  }
  return { config, moved };
}

/** Generated route label (D-042): "MDRT FYP Route", "(Rookie Agent)" added when needed to tell routes apart */
export function routeLabel(m: Milestone, r: Route, segmentNames: Map<string, string>) {
  const metrics = (rr: Route) => rr.derived_names.map(n => n.replace(/^derived\s+/i, '')).join(' + ') || '…';
  const base = `${m.name || 'Milestone'} ${metrics(r)} Route`;
  const twins = m.routes.filter(x => x !== r && metrics(x) === metrics(r));
  if (!twins.length) return base;
  const segs = r.segment_ids.map(id => segmentNames.get(id)).filter(Boolean).join(', ');
  return segs ? `${base} (${segs})` : base;
}

/** Which list tab a contest sits in (D-018). `today` is YYYY-MM-DD. */
export function tabFor(status: StatusCode, start: string | null, end: string | null, today: string): Tab {
  if (status !== 'APPROVED') return status;
  if (start && today < start) return 'SCHEDULED';
  if (end && today > end) return 'ENDED';
  return 'ONGOING';
}

/* ---------- Validation ---------- */
export interface StepIssue { step: StepKey; path: string; msg: string }
export interface RuleFacts { purpose: Purpose; output_type: string | null }
export interface ValidationContext {
  /** Facts about pinned rule versions, by rule_version_id. Rules not listed are reported missing. */
  rules: Map<string, RuleFacts>;
  /** Active codes per list */
  lovs: Record<string, Set<string>>;
}

const PURPOSE_NEEDS: Record<Purpose, string | null> = { ELIGIBILITY: 'FLAG', DERIVATION: 'NUMBER', MILESTONE: 'FLAG', REWARD: 'FLAG', GENERAL: null };
const PURPOSE_LABEL: Record<Purpose, string> = { ELIGIBILITY: 'an Eligibility', DERIVATION: 'a Derivation', MILESTONE: 'a Milestone', REWARD: 'a Reward', GENERAL: 'a General' };

export function validateStep(step: StepKey, d: ContestDoc, ctx: ValidationContext): StepIssue[] {
  const out: StepIssue[] = [];
  const add = (path: string, msg: string) => out.push({ step, path, msg });
  const c = d.config;
  const segIds = new Set(c.segments.map(s => s.id));
  const lov = (list: string, code: string | null, path: string, label: string) => {
    if (!code) add(path, `Choose ${label}`);
    else if (ctx.lovs[list] && !ctx.lovs[list].has(code)) add(path, `${label[0].toUpperCase() + label.slice(1)} "${code}" is no longer in the list`);
  };
  const rule = (ref: RuleRef | null, purpose: Purpose, path: string, required: boolean) => {
    if (!ref) { if (required) add(path, 'Choose a rule'); return; }
    const f = ctx.rules.get(ref.rule_version_id);
    if (!f) return add(path, 'The chosen rule version no longer exists');
    if (f.purpose !== purpose) add(path, `Choose ${PURPOSE_LABEL[purpose]} rule`);
    const needs = PURPOSE_NEEDS[purpose];
    if (needs && f.output_type !== needs) add(path, needs === 'FLAG' ? 'This needs a Yes / No rule' : 'This needs a rule that gives a number');
  };
  const segments = (ids: string[], path: string) => {
    if (!ids.length) add(path, 'Choose at least one segment');
    else if (ids.some(id => !segIds.has(id))) add(path, 'A chosen segment no longer exists');
  };

  if (step === 'overview') {
    if (!d.bulletin_number.trim()) add('bulletin_number', 'Enter the bulletin number');
    else if (!BULLETIN_PATTERN.test(d.bulletin_number.trim())) add('bulletin_number', 'Use letters, numbers, - and _ only');
    if (!d.name.trim()) add('name', 'Enter the contest name');
    if (!d.start_date) add('start_date', 'Select the start date');
    if (!d.end_date) add('end_date', 'Select the end date');
    else if (d.start_date && d.end_date < d.start_date) add('end_date', 'Must be on or after the start date');
    if (!d.visible_until) add('visible_until', 'Select the date');
    else if (d.end_date && d.visible_until < d.end_date) add('visible_until', 'Must be on or after the contest end date');
    if (d.submission_different === null) add('submission_different', 'Choose Yes or No');
    if (d.submission_different) {
      if (!d.submission_start_date) add('submission_start_date', 'Select the date');
      else if (d.start_date && d.submission_start_date < d.start_date) add('submission_start_date', 'Must be within the contest period');
      if (!d.submission_end_date) add('submission_end_date', 'Select the date');
      else if (d.end_date && d.submission_end_date > d.end_date) add('submission_end_date', 'Must be within the contest period');
      else if (d.submission_start_date && d.submission_end_date < d.submission_start_date) add('submission_end_date', 'Must be on or after the submission start date');
    }
  }

  if (step === 'eligibility') {
    if (!c.segments.length) add('segments', 'Add at least one eligible segment');
    const names = new Map<string, number>();
    c.segments.forEach(s => { const k = s.name.trim().toLowerCase(); if (k) names.set(k, (names.get(k) || 0) + 1); });
    c.segments.forEach(s => {
      const p = `segments.${s.id}`;
      if (!s.name.trim()) add(`${p}.name`, 'Enter the segment name');
      else if (names.get(s.name.trim().toLowerCase())! > 1) add(`${p}.name`, 'Each segment needs a different name');
      if (!s.levels.length) add(`${p}.levels`, 'Choose at least one agent level');
      else if (ctx.lovs.AGENT_LEVEL && s.levels.some(l => l !== 'ALL' && !ctx.lovs.AGENT_LEVEL.has(l))) add(`${p}.levels`, 'A chosen level is no longer in the list');
      if (!s.as_on_date) add(`${p}.as_on_date`, 'Select the date');
      rule(s.agent_rule, 'ELIGIBILITY', `${p}.agent_rule`, false);
    });
  }

  if (step === 'metrics') {
    if (!c.metrics.length) add('metrics', 'Add at least one metric');
    c.metrics.forEach(m => {
      const p = `metrics.${m.id}`;
      lov('BASE_METRIC', m.base_metric, `${p}.base_metric`, 'a base metric');
      if (!m.derived_name.trim()) add(`${p}.derived_name`, 'Enter the derived metric name');
      rule(m.rule, 'DERIVATION', `${p}.rule`, true);
      segments(m.segment_ids, `${p}.segment_ids`);
    });
    // One derived name on several cards is fine only when their segments don't overlap (D-031)
    c.metrics.forEach((m, i) => {
      const clash = c.metrics.slice(0, i).find(o => o.derived_name.trim() && o.derived_name.trim().toLowerCase() === m.derived_name.trim().toLowerCase()
        && o.segment_ids.some(s => m.segment_ids.includes(s)));
      if (clash) add(`metrics.${m.id}.segment_ids`, `"${m.derived_name.trim()}" is already worked out for one of these segments on an earlier metric`);
    });
  }

  if (step === 'rewards') {
    const derived = new Set(derivedNames(c));
    c.gates.forEach(g => {
      const p = `gates.${g.id}`;
      segments(g.segment_ids, `${p}.segment_ids`);
      if (!g.criteria_name.trim()) add(`${p}.criteria_name`, 'Enter the criteria name');
      rule(g.rule, 'MILESTONE', `${p}.rule`, true);
    });
    if (!c.reward_definitions.length) add('reward_definitions', 'Add a reward definition');
    c.reward_definitions.forEach(def => {
      if (!def.milestones.length) add(`definitions.${def.id}`, 'Add at least one milestone');
      const prios = new Map<number, number>(), names = new Map<string, number>();
      def.milestones.forEach(m => {
        if (m.priority != null) prios.set(m.priority, (prios.get(m.priority) || 0) + 1);
        const k = m.name.trim().toLowerCase(); if (k) names.set(k, (names.get(k) || 0) + 1);
      });
      def.milestones.forEach(m => {
        const p = `milestones.${m.id}`;
        if (m.priority == null || !Number.isInteger(m.priority) || m.priority < 1) add(`${p}.priority`, 'Enter a whole number from 1');
        else if (prios.get(m.priority)! > 1) add(`${p}.priority`, 'Each milestone needs a different priority');
        if (!m.name.trim()) add(`${p}.name`, 'Enter the milestone name');
        else if (names.get(m.name.trim().toLowerCase())! > 1) add(`${p}.name`, 'Each milestone needs a different name');
        if (!m.routes.length) add(p, 'Add at least one route');
        m.routes.forEach(r => {
          const rp = `routes.${r.id}`;
          segments(r.segment_ids, `${rp}.segment_ids`);
          if (!r.derived_names.length) add(`${rp}.derived_names`, 'Choose at least one derived metric');
          else if (r.derived_names.some(n => !derived.has(n))) add(`${rp}.derived_names`, 'A chosen derived metric no longer exists');
          if (r.value == null || Number.isNaN(r.value)) add(`${rp}.value`, 'Enter the milestone value');
          else if (r.value < 0) add(`${rp}.value`, 'Must be 0 or more');
          rule(r.rule, 'MILESTONE', `${rp}.rule`, true);
        });
      });
    });
    if (!c.rewards.length) add('rewards', 'Add at least one reward');
    const milestoneIds = new Set(c.reward_definitions.flatMap(d => d.milestones.map(m => m.id)));
    c.rewards.forEach(w => {
      const wp = `rewards.${w.id}`;
      if (w.milestone_id && !milestoneIds.has(w.milestone_id)) add(`${wp}.milestone_id`, 'The chosen milestone no longer exists');
      lov('REWARD_TYPE', w.type, `${wp}.type`, 'a reward type');
      if (!w.object_value.trim()) add(`${wp}.object_value`, 'Enter the reward');
      lov('REWARD_RESOLUTION', w.resolution, `${wp}.resolution`, 'a resolution');
      if (w.cap_value == null || !Number.isInteger(w.cap_value) || w.cap_value < 1) add(`${wp}.cap_value`, 'Enter a whole number from 1');
      lov('REWARD_CAP_INSTANCE', w.cap_instance, `${wp}.cap_instance`, 'a cap instance');
      lov('RECURRENCE', w.recurrence, `${wp}.recurrence`, 'a recurrence');
      // A reward needs something that says who earns it: a milestone, a reward rule or both (D-064)
      if (!w.milestone_id && !w.rule) add(`${wp}.milestone_id`, 'Choose the milestone that earns this reward, or a reward rule');
      rule(w.rule, 'REWARD', `${wp}.rule`, false);
    });
    lov('TOTAL_REWARDS', c.total_rewards, 'total_rewards', 'how rewards add up');
  }

  if (step === 'content') {
    if (c.content.notes.length > NOTES_MAX) add('content.notes', `Keep notes to ${NOTES_MAX} characters`);
  }
  return out;
}

export function validateAll(d: ContestDoc, ctx: ValidationContext): StepIssue[] {
  return STEPS.flatMap(s => validateStep(s.key, d, ctx));
}

/* ---------- Participant lists (D-025) ---------- */
export const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,30}$/;
export interface ParsedParticipants { ids: string[]; errors: string[]; duplicates: number; blanks: number }
/** One ID column with an AGENT_ID or AGENT_CODE header. Blanks and duplicates are dropped. */
export function parseParticipants(text: string): ParsedParticipants {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const errors: string[] = [];
  const header = (lines[0] || '').split(',')[0].trim().replace(/^"|"$/g, '').toUpperCase();
  if (header !== 'AGENT_ID' && header !== 'AGENT_CODE') errors.push('Line 1: the first row must be the header AGENT_ID or AGENT_CODE');
  if ((lines[0] || '').split(',').filter(x => x.trim()).length > 1) errors.push('Line 1: the file must have one column');
  const seen = new Set<string>();
  let duplicates = 0, blanks = 0;
  lines.slice(1).forEach((raw, i) => {
    const v = raw.trim().replace(/^"|"$/g, '').trim();
    if (!v) { blanks++; return; }
    if (raw.includes(',')) { errors.push(`Line ${i + 2}: only one value per row`); return; }
    if (!AGENT_ID_PATTERN.test(v)) { errors.push(`Line ${i + 2}: "${v.slice(0, 40)}" isn't a valid agent ID`); return; }
    if (seen.has(v)) duplicates++; else seen.add(v);
  });
  return { ids: [...seen], errors: errors.slice(0, 20).concat(errors.length > 20 ? [`…and ${errors.length - 20} more`] : []), duplicates, blanks };
}

export * from './pipeline.ts';
