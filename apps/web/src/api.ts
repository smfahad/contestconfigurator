import type { Catalogue, DependsOn, Issue, PublishedRule, RuleDefinition, RuleKind, ValueType } from '@cc/rule-engine';

/* Typed calls to the API. Errors come back as ApiError with the server's message. */

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly issues: Issue[] = []) { super(message); }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.issues || []);
  return data as T;
}
const get = <T>(url: string) => call<T>('GET', url);

export interface CatalogueField { id: string; name: string; label: string; type: 'STRING' | 'NUMBER' | 'DATE' | 'ENUM'; values: { value: string; label: string }[]; description: string }
export interface CatalogueTableRow { id: string; code: string; label: string; physical_name: string; grain: string; role: 'AGENT' | 'FACT'; description: string; fields: CatalogueField[] }

export interface RuleListRow {
  id: string; rule_no: number; name: string; output_column: string; kind: RuleKind; description: string;
  latest_version: number | null; latest_version_id: string | null; has_draft: boolean; archived_at: string | null; updated_at: string;
  output_type: ValueType | null; readable_text: string | null; published_at: string | null;
  depends_on: DependsOn[]; contest_count: number; rule_count: number; stage: number | null;
}
export interface RuleVersion {
  id: string; version: number; name: string; output_column: string; kind: RuleKind; output_type: ValueType | null;
  readable_text: string; note: string; published_at: string; definition_hash: string; definition: RuleDefinition;
  depends_on: DependsOn[]; output_values: string[]; compiled_sql: string; compiled_pyspark: string;
}
export interface RuleRow {
  id: string; rule_no: number; name: string; output_column: string; kind: RuleKind; description: string;
  draft: RuleDefinition | null; draft_updated_at: string | null; latest_version: number | null; archived_at: string | null;
  created_at: string; updated_at: string;
}
export interface RuleDetail {
  rule: RuleRow;
  versions: RuleVersion[];
  used_by: {
    contests: { id: string; code: string; name: string; version: number }[];
    rules: { id: string; rule_no: number; name: string; output_column: string; version: number }[];
    any_version_count: number;
  };
}
export interface RuleSave { name: string; output_column: string; description: string; definition: RuleDefinition }

export type ContestStatus = 'DRAFT' | 'ACTIVE' | 'CLOSED';
export interface ContestListRow { id: string; code: string; name: string; start_date: string | null; end_date: string | null; status: ContestStatus; updated_at: string; rule_count: number }
export interface ContestRuleRow {
  rule_id: string; rule_version_id: string; usage: string; rule_no: number; name: string; output_column: string;
  latest_version: number | null; latest_version_id: string | null; archived_at: string | null; version: number; kind: RuleKind;
  output_type: ValueType | null; readable_text: string; depends_on: DependsOn[];
}
export interface Contest {
  id: string; code: string; name: string; description: string; start_date: string | null; end_date: string | null;
  status: ContestStatus; config: Record<string, unknown>; created_at: string; updated_at: string; rules: ContestRuleRow[];
}
export interface ContestSave {
  code: string; name: string; description: string; start_date: string | null; end_date: string | null; status: ContestStatus;
  config: Record<string, unknown>; rules: { rule_id: string; rule_version_id: string; usage: string }[];
}
export interface Pipeline {
  steps: { rule_id: string; rule_no: number; name: string; output_column: string; version: number; kind: RuleKind; stage: number; attached: boolean }[];
  pyspark: string;
  warnings: string[];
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
  publishRule: (id: string, note = '') => call<{ id: string | null; version: number; unchanged: boolean }>('POST', `/api/rules/${id}/publish`, { note }),
  archiveRule: (id: string, archived: boolean) => call('POST', `/api/rules/${id}/archive`, { archived }),
  deleteRule: (id: string) => call('DELETE', `/api/rules/${id}`),

  contests: () => get<ContestListRow[]>('/api/contests'),
  contest: (id: string) => get<Contest>(`/api/contests/${id}`),
  createContest: (b: ContestSave) => call<{ id: string }>('POST', '/api/contests', b),
  saveContest: (id: string, b: ContestSave) => call('PUT', `/api/contests/${id}`, b),
  deleteContest: (id: string) => call('DELETE', `/api/contests/${id}`),
  pipeline: (id: string) => get<Pipeline>(`/api/contests/${id}/pipeline`),
};
