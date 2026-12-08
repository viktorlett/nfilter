// Shared types used by both the server and the browser.

export const COLUMN_TYPES = ["text", "number", "email", "phone", "date", "boolean", "select"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  number: "Number",
  email: "Email",
  phone: "Phone",
  date: "Date",
  boolean: "Checkbox",
  select: "Select",
};

export interface Column {
  id: number;
  databaseId: number;
  name: string;
  key: string;
  type: ColumnType;
  required: boolean;
  options: string[];
  position: number;
}

export type CellValue = string | number | boolean | null;
export type RecordData = Record<string, CellValue>;

export interface DataRecord {
  id: number;
  data: RecordData;
  createdAt: string;
}

export interface DatabaseSummary {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  recordCount: number;
  viewCount: number;
}

export interface DatabaseDetail {
  id: number;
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

export interface View {
  id: number;
  databaseId: number;
  name: string;
  filter: FilterGroup;
  sorts: SortRule[];
}

export const emptyFilter = (): FilterGroup => ({ type: "group", conjunction: "and", children: [] });

type OperatorSpec = { op: Operator; label: string; input: "none" | "single" | "multi" };

const TEXT_OPS: OperatorSpec[] = [
  { op: "contains", label: "contains", input: "single" },
  { op: "not_contains", label: "does not contain", input: "single" },
  { op: "equals", label: "is", input: "single" },
  { op: "not_equals", label: "is not", input: "single" },
  { op: "starts_with", label: "starts with", input: "single" },
  { op: "ends_with", label: "ends with", input: "single" },
  { op: "is_empty", label: "is empty", input: "none" },
  { op: "is_not_empty", label: "is not empty", input: "none" },
];

export const OPERATORS_BY_TYPE: Record<ColumnType, OperatorSpec[]> = {
  text: TEXT_OPS,
  email: TEXT_OPS,
  phone: TEXT_OPS,
  number: [
    { op: "equals", label: "=", input: "single" },
    { op: "not_equals", label: "≠", input: "single" },
    { op: "gt", label: ">", input: "single" },
    { op: "gte", label: "≥", input: "single" },
    { op: "lt", label: "<", input: "single" },
    { op: "lte", label: "≤", input: "single" },
    { op: "is_empty", label: "is empty", input: "none" },
    { op: "is_not_empty", label: "is not empty", input: "none" },
  ],
  date: [
    { op: "equals", label: "is", input: "single" },
    { op: "before", label: "is before", input: "single" },
    { op: "after", label: "is after", input: "single" },
    { op: "on_or_before", label: "is on or before", input: "single" },
    { op: "on_or_after", label: "is on or after", input: "single" },
    { op: "is_empty", label: "is empty", input: "none" },
    { op: "is_not_empty", label: "is not empty", input: "none" },
  ],
  boolean: [
    { op: "is_true", label: "is checked", input: "none" },
    { op: "is_false", label: "is unchecked", input: "none" },
  ],
  select: [
    { op: "equals", label: "is", input: "single" },
    { op: "not_equals", label: "is not", input: "single" },
    { op: "is_any_of", label: "is any of", input: "multi" },
    { op: "is_none_of", label: "is none of", input: "multi" },
    { op: "is_empty", label: "is empty", input: "none" },
    { op: "is_not_empty", label: "is not empty", input: "none" },
  ],
};

export function operatorSpec(type: ColumnType, op: Operator): OperatorSpec | undefined {
  return OPERATORS_BY_TYPE[type].find((o) => o.op === op);
}

export const CHANNELS = ["email", "sms", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "Email",
  sms: "SMS",
  whatsapp: "WhatsApp",
};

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
}

export interface ActionRun {
  id: number;
  viewId: number | null;
  viewName: string | null;
  databaseId: number;
  databaseName: string;
  channel: Channel;
  provider: string;
  status: "running" | "completed" | "failed";
  config: ActionConfig;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  createdAt: string;
  finishedAt: string | null;
}

export interface ActionMessage {
  id: number;
  recordId: number | null;
  recipient: string | null;
  subject: string | null;
  body: string | null;
  status: "sent" | "failed" | "skipped";
  providerMessageId: string | null;
  error: string | null;
}
