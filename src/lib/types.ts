// Shared types used by both the server and the browser.

export const COLUMN_TYPES = ["text", "number", "email", "phone", "date", "boolean", "select"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const INDEX_STATUSES = ["none", "building", "ready", "failed"] as const;
export type IndexStatus = (typeof INDEX_STATUSES)[number];

export interface Column {
  id: string;
  databaseId: string;
  name: string;
  key: string;
  type: ColumnType;
  required: boolean;
  options: string[];
  position: number;
  indexStatus: IndexStatus;
  indexError: string | null;
  /** Set on view columns: columns that exist only in this saved view. Their values are stored per view. */
  viewId?: string;
}

export type CellValue = string | number | boolean | null;
export type RecordData = Record<string, CellValue>;

export interface DataRecord {
  id: string;
  data: RecordData;
  createdAt: string;
  /** Values of the view's own columns, when the rows were read for a view. */
  viewData?: RecordData;
}

export interface DatabaseSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  recordCount: number;
  viewCount: number;
}

export interface DatabaseDetail {
  id: string;
  name: string;
  description: string | null;
  columns: Column[];
  views: View[];
}

export type Operator =
  | "contains"
  | "not_contains"
  | "equals"
  | "not_equals"
  | "starts_with"
  | "ends_with"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "before"
  | "after"
  | "on_or_before"
  | "on_or_after"
  | "is_true"
  | "is_false"
  | "is_any_of"
  | "is_none_of"
  | "is_empty"
  | "is_not_empty";

export interface FilterCondition {
  type: "condition";
  columnKey: string;
  operator: Operator;
  value?: string | string[];
}

export interface FilterGroup {
  type: "group";
  conjunction: "and" | "or";
  children: FilterNode[];
}

export type FilterNode = FilterCondition | FilterGroup;

export interface SortRule {
  columnKey: string;
  direction: "asc" | "desc";
}

/** Most rows a view can be limited to. */
export const MAX_ROW_LIMIT = 1_000_000;

/** A view's rows: those matching `filter`, in `sorts` order, the first `limit`, and inside `scope` if set. */
export interface RowScope {
  filter: FilterGroup;
  sorts: SortRule[];
  limit: number | null;
  scope?: RowScope | null;
}

export interface View {
  id: string;
  databaseId: string;
  name: string;
  filter: FilterGroup;
  sorts: SortRule[];
  /** The view this one was made from as its next step, or null (also once that view is deleted). */
  parentViewId: string | null;
  /** For a step view: the locked, inherited first half of `filter` (src/lib/view-chain.ts). */
  parentFilter: FilterGroup | null;
  /** Only the first N rows of the filter, in sort order; null for every row. */
  rowLimit: number | null;
  /** For a step of a limited view: the rows of that view, which this one stays inside. */
  parentScope: RowScope | null;
  /** Columns that exist only in this view. */
  columns: Column[];
  /** Forms linked to this view. */
  forms: ViewForm[];
}

/** Most columns one view can add. */
export const MAX_VIEW_COLUMNS = 20;

export const emptyFilter = (): FilterGroup => ({ type: "group", conjunction: "and", children: [] });

/** An operator and the kind of value it takes. Its UI name is in the i18n catalogs (operators.*). */
type OperatorSpec = { op: Operator; input: "none" | "single" | "multi" };

const TEXT_OPS: OperatorSpec[] = [
  { op: "contains", input: "single" },
  { op: "not_contains", input: "single" },
  { op: "equals", input: "single" },
  { op: "not_equals", input: "single" },
  { op: "starts_with", input: "single" },
  { op: "ends_with", input: "single" },
  { op: "is_empty", input: "none" },
  { op: "is_not_empty", input: "none" },
];

export const OPERATORS_BY_TYPE: Record<ColumnType, OperatorSpec[]> = {
  text: TEXT_OPS,
  email: TEXT_OPS,
  phone: TEXT_OPS,
  number: [
    { op: "equals", input: "single" },
    { op: "not_equals", input: "single" },
    { op: "gt", input: "single" },
    { op: "gte", input: "single" },
    { op: "lt", input: "single" },
    { op: "lte", input: "single" },
    { op: "is_empty", input: "none" },
    { op: "is_not_empty", input: "none" },
  ],
  date: [
    { op: "equals", input: "single" },
    { op: "before", input: "single" },
    { op: "after", input: "single" },
    { op: "on_or_before", input: "single" },
    { op: "on_or_after", input: "single" },
    { op: "is_empty", input: "none" },
    { op: "is_not_empty", input: "none" },
  ],
  boolean: [
    { op: "is_true", input: "none" },
    { op: "is_false", input: "none" },
  ],
  select: [
    { op: "equals", input: "single" },
    { op: "not_equals", input: "single" },
    { op: "is_any_of", input: "multi" },
    { op: "is_none_of", input: "multi" },
    { op: "is_empty", input: "none" },
    { op: "is_not_empty", input: "none" },
  ],
};

export function operatorSpec(type: ColumnType, op: Operator): OperatorSpec | undefined {
  return OPERATORS_BY_TYPE[type].find((o) => o.op === op);
}

export const FORM_PROVIDERS = ["google", "microsoft", "other"] as const;
export type FormProvider = (typeof FORM_PROVIDERS)[number];

/** A Google / Microsoft / other form linked to a view. Its answers fill the view's own columns. */
export interface ViewForm {
  id: string;
  viewId: string;
  name: string;
  /** Used in {{form_link:key}}; the view's first form is also {{form_link}}. */
  key: string;
  provider: FormProvider;
  formUrl: string;
  /** Column (database or view) whose value identifies the row in a response, usually an email. */
  identifierKey: string;
  /** Google Forms pre-fill: entry id (e.g. "1234567") -> column key. */
  prefill: Record<string, string>;
  createdAt: string;
}

/** Most forms one view can have: one form per view, which the view's templates link to. */
export const MAX_VIEW_FORMS = 1;

/** A saved message (email, SMS or WhatsApp): for the whole workspace, or only for one view. */
export interface MessageTemplate {
  id: string;
  viewId: string | null;
  /** The view form {{form_link}} points to (view templates only). */
  formId: string | null;
  formName: string | null;
  name: string;
  channel: Channel;
  subject: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  /** For view templates: where the view is. */
  viewName: string | null;
  databaseId: string | null;
}

export const CHANNELS = ["email", "sms", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Which column types can hold a recipient for each channel. */
export const RECIPIENT_TYPES: Record<Channel, ColumnType[]> = {
  email: ["email"],
  sms: ["phone"],
  whatsapp: ["phone"],
};

export interface ActionConfig {
  channel: Channel;
  recipientKey: string;
  subject?: string;
  body: string;
  dedupe: boolean;
  /** The view's forms when the run started, so {{form_link}} doesn't change during or after a send. */
  forms?: Pick<ViewForm, "key" | "provider" | "formUrl" | "prefill">[];
}

export const RUN_STATUSES = ["draft", "queued", "running", "completed", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface ActionRun {
  id: string;
  /** The name the user gave the action. */
  name: string;
  /** The template it started from, while that template exists. */
  templateId: string | null;
  templateName: string | null;
  viewId: string | null;
  viewName: string | null;
  databaseId: string;
  databaseName: string;
  channel: Channel;
  provider: string;
  /** "draft": saved, not sent yet. */
  status: RunStatus;
  config: ActionConfig;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  createdAt: string;
  finishedAt: string | null;
}

export interface ActionMessage {
  id: string;
  recordId: string | null;
  recipient: string | null;
  subject: string | null;
  body: string | null;
  status: "sent" | "failed" | "skipped";
  providerMessageId: string | null;
  error: string | null;
}
