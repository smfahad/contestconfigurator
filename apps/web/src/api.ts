import type { Catalogue, DependsOn, Issue, PublishedRule, Purpose, RuleDefinition, RuleKind, RulePart, ValueType } from '@cc/rule-engine';
import type { ContestDoc, FileRef, StatusCode, StepIssue, Tab } from '@cc/contest';

/* Typed calls to the API. Errors come back as ApiError with the server's message. */

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly issues: Issue[] = []) { super(message); }
}

export class ApiIssues extends Error {
  constructor(readonly status: number, message: string, readonly stepIssues: StepIssue[], readonly lines: string[]) { super(message); }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    // Contest submit issues carry a step; rule issues don't
    if (data?.issues?.[0]?.step || data?.lines) throw new ApiIssues(res.status, data.error, data.issues || [], data.lines || []);
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.issues || []);
  }
  return data as T;
}
const get = <T>(url: string) => call<T>('GET', url);

export interface CatalogueField { id: string; name: string; label: string; type: 'STRING' | 'NUMBER' | 'DATE' | 'ENUM'; values: { value: string; label: string }[]; description: string }
export interface CatalogueTableRow { id: string; code: string; label: string; physical_name: string; grain: string; role: 'AGENT' | 'FACT'; description: string; fields: CatalogueField[] }

export interface RuleListRow {
  id: string; rule_no: number; name: string; output_column: string; kind: RuleKind; purpose: Purpose; description: string;
  latest_version: number | null; latest_version_id: string | null; has_draft: boolean; archived_at: string | null; updated_at: string;
  output_type: ValueType | null; readable_text: string | null; published_at: string | null;
  depends_on: DependsOn[]; contest_count: number; rule_count: number; stage: number | null;
}
export interface RuleVersion {
  id: string; version: number; name: string; output_column: string; kind: RuleKind; purpose: Purpose; output_type: ValueType | null;
  readable_text: string; note: string; published_at: string; definition_hash: string; definition: RuleDefinition;
  depends_on: DependsOn[]; output_values: string[]; compiled_sql: string; compiled_pyspark: string;
}
export interface RuleRow {
  id: string; rule_no: number; name: string; output_column: string; kind: RuleKind; purpose: Purpose; description: string;
  draft: RuleDefinition | null; draft_updated_at: string | null; latest_version: number | null; archived_at: string | null;
  created_at: string; updated_at: string;
}
export interface RuleDetail {
  rule: RuleRow;
  versions: RuleVersion[];
  used_by: {
    contests: { id: string; bulletin_number: string; name: string; version: number }[];
    rules: { id: string; rule_no: number; name: string; output_column: string; version: number }[];
    any_version_count: number;
  };
}
export interface RuleSave { name: string; output_column: string; description: string; purpose: Purpose; definition: RuleDefinition }

export interface ContestListRow { id: string; bulletin_number: string | null; name: string; start_date: string | null; end_date: string | null; status: StatusCode; tab: Tab; updated_at: string }
/** Display details for a pinned rule version */
export interface RuleInfo {
  rule_version_id: string; rule_id: string; rule_no: number; name: string; output_column: string; version: number;
  purpose: Purpose; output_type: ValueType | null; latest_version: number | null; latest_version_id: string | null; archived_at: string | null;
}
export interface ContestDetail {
  id: string; status: StatusCode; tab: Tab; submitted_at: string | null; approved_at: string | null; rejection_comment: string; updated_at: string;
  doc: ContestDoc; rule_info: Record<string, RuleInfo>;
}
export interface LovItem { id: string; list_code: string; code: string; label: string; sort_order: number; active: boolean; attrs: { parent?: string; attribute?: string; help?: string } }
export type Lovs = Record<string, LovItem[]>;
export interface Uploaded extends FileRef { note: string }

/** What publishing did: the new version, the rules that read it and got new versions too, and draft contests moved (D-060) */
export interface PublishResult {
  id: string | null; version: number; unchanged: boolean;
  updated: { rule_no: number; output_column: string; version: number; reads: string[] }[];
  skipped: { rule_no: number; output_column: string; why: string }[];
  contests_moved: { name: string; uses: number }[];
}

export const api = {
  engineContext: () => get<{ catalogue: Catalogue; rules: PublishedRule[] }>('/api/engine-context'),

  catalogue: () => get<{ tables: CatalogueTableRow[] }>('/api/catalogue'),
  createTable: (b: Omit<CatalogueTableRow, 'id' | 'fields'>) => call<{ id: string }>('POST', '/api/catalogue/tables', b),
  updateTable: (id: string, b: Omit<CatalogueTableRow, 'id' | 'fields'>) => call('PUT', `/api/catalogue/tables/${id}`, b),
  deleteTable: (id: string) => call('DELETE', `/api/catalogue/tables/${id}`),
  createField: (tableId: string, b: Omit<CatalogueField, 'id'>) => call<{ id: string }>('POST', `/api/catalogue/tables/${tableId}/fields`, b),
  updateField: (id: string, b: Omit<CatalogueField, 'id'>) => call('PUT', `/api/catalogue/fields/${id}`, b),
  deleteField: (id: string) => call('DELETE', `/api/catalogue/fields/${id}`),

  rules: () => get<RuleListRow[]>('/api/rules'),
  rule: (id: string) => get<RuleDetail>(`/api/rules/${id}`),
  createRule: (b: RuleSave) => call<{ id: string; rule_no: number }>('POST', '/api/rules', b),
  saveRule: (id: string, b: RuleSave) => call('PUT', `/api/rules/${id}`, b),
  discardDraft: (id: string) => call('DELETE', `/api/rules/${id}/draft`),
  publishRule: (id: string, note = '') => call<PublishResult>('POST', `/api/rules/${id}/publish`, { note }),
  archiveRule: (id: string, archived: boolean) => call('POST', `/api/rules/${id}/archive`, { archived }),
  deleteRule: (id: string) => call('DELETE', `/api/rules/${id}`),
  /** These published versions and everything they read: what a rule's combined SQL, PySpark and JSON need */
  ruleClosure: (deps: DependsOn[]) => call<RulePart[]>('POST', '/api/rule-versions/closure', { deps: deps.map(d => ({ rule_id: d.rule_id, version: d.version })) }),

  contests: () => get<ContestListRow[]>('/api/contests'),
  contest: (id: string) => get<ContestDetail>(`/api/contests/${id}`),
  createContest: (b: ContestDoc) => call<{ id: string }>('POST', '/api/contests', b),
  saveContest: (id: string, b: ContestDoc) => call('PUT', `/api/contests/${id}`, b),
  deleteContest: (id: string) => call('DELETE', `/api/contests/${id}`),
  submitContest: (id: string) => call('POST', `/api/contests/${id}/submit`, {}),
  approveContest: (id: string) => call('POST', `/api/contests/${id}/approve`, {}),
  rejectContest: (id: string, comment: string) => call('POST', `/api/contests/${id}/reject`, { comment }),
  exportContest: (id: string) => get<unknown>(`/api/contests/${id}/export`),
  /** The contest as one PySpark script that works out its results */
  exportContestPy: async (id: string) => {
    const res = await fetch(`/api/contests/${id}/export.py`);
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error || `Request failed (${res.status})`, []);
    return res.text();
  },

  lovs: () => get<{ lists: Lovs }>('/api/lovs'),
  createLov: (b: { list_code: string; code: string; label: string; attrs: LovItem['attrs'] }) => call<{ id: string }>('POST', '/api/lovs', b),
  updateLov: (id: string, b: { label: string; sort_order: number; active: boolean; attrs: LovItem['attrs'] }) => call('PUT', `/api/lovs/${id}`, b),
  deleteLov: (id: string) => call('DELETE', `/api/lovs/${id}`),

  upload: (kind: 'LOGO' | 'BROCHURE' | 'PARTICIPANTS', name: string, type: string, data: string) =>
    call<Uploaded>('POST', '/api/files', { kind, name, type, data }),
};
