// Drizzle schema: the single source of truth for the MySQL tables.
// After changing it run `npm run db:generate` to create a migration in drizzle/, then `npm run db:migrate`.
import {
  type AnyMySqlColumn,
  bigint,
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { CHANNELS, COLUMN_TYPES, FORM_PROVIDERS, INDEX_STATUSES, type ActionConfig, type CellValue, type FilterGroup, type RecordData, type RowScope, type SortRule } from "../lib/types";

const createdAt = () => timestamp("created_at", { mode: "string" }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { mode: "string" }).notNull().defaultNow().onUpdateNow();

// ---------- accounts and workspaces (stage 4) ----------

export const users = mysqlTable(
  "users",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    /** Stored lower-cased. */
    email: varchar("email", { length: 191 }).notNull(),
    name: varchar("name", { length: 191 }).notNull(),
    /** scrypt hash, see src/lib/passwords.ts */
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_users_email").on(t.email)],
);

/** A tenant. Every database (and everything under it) belongs to exactly one workspace. */
export const workspaces = mysqlTable("workspaces", {
  id: int("id", { unsigned: true }).autoincrement().primaryKey(),
  name: varchar("name", { length: 191 }).notNull(),
  createdAt: createdAt(),
});

export const WORKSPACE_ROLES = ["owner", "member"] as const;

export const workspaceMembers = mysqlTable(
  "workspace_members",
  {
    workspaceId: int("workspace_id", { unsigned: true })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: int("user_id", { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: mysqlEnum("role", WORKSPACE_ROLES).notNull().default("member"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("idx_members_user").on(t.userId)],
);

/** Login sessions. Only the SHA-256 of the cookie token is stored. */
export const sessions = mysqlTable(
  "sessions",
  {
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    userId: int("user_id", { unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The workspace this session is working in; switched with POST /api/auth/workspace. */
    workspaceId: int("workspace_id", { unsigned: true }).references(() => workspaces.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { mode: "string" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);

// ---------- data ----------

export const databases = mysqlTable(
  "nf_databases",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    /** Tenant key. Columns, rows, views and indexes are reached through their database, so this one key scopes them all. */
    workspaceId: int("workspace_id", { unsigned: true })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 191 }).notNull(),
    description: text("description"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_databases_ws").on(t.workspaceId, t.updatedAt)],
);

/** User-defined, typed columns of a database. */
export const columns = mysqlTable(
  "nf_columns",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    databaseId: int("database_id", { unsigned: true })
      .notNull()
      .references(() => databases.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 191 }).notNull(),
    key: varchar("key", { length: 64 }).notNull(),
    type: mysqlEnum("type", COLUMN_TYPES).notNull(),
    required: boolean("required").notNull().default(false),
    options: json("options").$type<string[]>(),
    position: int("position").notNull().default(0),
    /** Lifecycle of this column's lookup index in record_index (see src/lib/indexing.ts). */
    indexStatus: mysqlEnum("index_status", INDEX_STATUSES).notNull().default("none"),
    indexError: varchar("index_error", { length: 500 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_column_key").on(t.databaseId, t.key)],
);

/** Rows. Values live in a JSON document keyed by column key. */
export const records = mysqlTable(
  "records",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    databaseId: int("database_id", { unsigned: true })
      .notNull()
      .references(() => databases.id, { onDelete: "cascade" }),
    data: json("data").$type<RecordData>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_records_db").on(t.databaseId, t.id)],
);

/**
 * Lookup index for filtering and sorting: one row per (record, indexed column) holding the value in a
 * form MySQL can use an index on. Values are derived from records.data by SQL (src/lib/indexing.ts),
 * so there is no DDL per user column and no limit on how many columns can be indexed.
 *
 * NOTE: `str` must be COLLATE utf8mb4_bin (matching JSON_UNQUOTE) so string comparisons behave the same
 * with and without the index. drizzle-kit doesn't model collations, so drizzle/0001_*.sql sets it by hand.
 */
export const recordIndex = mysqlTable(
  "record_index",
  {
    recordId: bigint("record_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => records.id, { onDelete: "cascade" }),
    columnId: int("column_id", { unsigned: true })
      .notNull()
      .references(() => columns.id, { onDelete: "cascade" }),
    /** number columns */
    num: decimal("num", { precision: 30, scale: 10, mode: "string" }),
    /** lowercased text/select/date value, cut to 255 characters; NULL when empty */
    str: varchar("str", { length: 255 }),
    /** true when `str` is a cut-off prefix of a longer value */
    trunc: boolean("trunc").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.recordId, t.columnId] }),
    index("idx_ri_num").on(t.columnId, t.num, t.recordId),
    index("idx_ri_str").on(t.columnId, t.str, t.recordId),
    index("idx_ri_trunc").on(t.columnId, t.trunc, t.recordId),
  ],
);

/** Background jobs (index builds, large sends). Claimed by the worker in src/lib/worker.ts. */
export const jobs = mysqlTable(
  "jobs",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    type: varchar("type", { length: 64 }).notNull(),
    payload: json("payload").$type<Record<string, unknown>>().notNull(),
    status: mysqlEnum("status", ["queued", "running", "completed", "failed"]).notNull().default("queued"),
    attempts: int("attempts").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(3),
    error: varchar("error", { length: 1000 }),
    runAt: timestamp("run_at", { mode: "string" }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { mode: "string" }),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { mode: "string" }),
  },
  (t) => [index("idx_jobs_poll").on(t.status, t.runAt, t.id)],
);

/** Saved views: a named filter + sort over a database. */
export const views = mysqlTable("nf_views", {
  id: int("id", { unsigned: true }).autoincrement().primaryKey(),
  databaseId: int("database_id", { unsigned: true })
    .notNull()
    .references(() => databases.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 191 }).notNull(),
  filter: json("filter").$type<FilterGroup>().notNull(),
  sorts: json("sorts").$type<SortRule[]>().notNull(),
  /** The view this one was made from as its next step (see src/lib/view-chain.ts). Set once, never changed. */
  parentViewId: int("parent_view_id", { unsigned: true }).references((): AnyMySqlColumn => views.id, { onDelete: "set null" }),
  /** Snapshot of the parent's filter when this step was made: the locked first half of `filter`. */
  parentFilter: json("parent_filter").$type<FilterGroup>(),
  /** Keep only the first N rows of the filter, in the view's sort order (null: every row). */
  rowLimit: int("row_limit", { unsigned: true }),
  /** For a step of a view with a row limit: that view's rows, which this view stays inside (src/lib/row-scope.ts). */
  parentScope: json("parent_scope").$type<RowScope>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Extra columns that belong to one saved view only (e.g. "Contacted?" for one audience). They never show up in
 * the database's columns, other views, imports or templates. Keys don't collide with the database's column keys.
 */
export const viewColumns = mysqlTable(
  "nf_view_columns",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    viewId: int("view_id", { unsigned: true })
      .notNull()
      .references(() => views.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 191 }).notNull(),
    key: varchar("key", { length: 64 }).notNull(),
    type: mysqlEnum("type", COLUMN_TYPES).notNull(),
    options: json("options").$type<string[]>(),
    position: int("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_view_column_key").on(t.viewId, t.key)],
);

/** Values of view columns, one row per (view column, row). A missing row means the cell is empty. */
export const viewCellValues = mysqlTable(
  "nf_view_cell_values",
  {
    columnId: int("column_id", { unsigned: true })
      .notNull()
      .references(() => viewColumns.id, { onDelete: "cascade" }),
    recordId: bigint("record_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => records.id, { onDelete: "cascade" }),
    value: json("value").$type<CellValue>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.columnId, t.recordId] }), index("idx_vcv_record").on(t.recordId)],
);

/**
 * A Google / Microsoft / other form linked to a view. Messages link to it with {{form_link}}; its answers
 * (CSV import or the webhook) fill the view's own columns. Only the SHA-256 of the webhook token is stored.
 */
export const viewForms = mysqlTable(
  "nf_view_forms",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    viewId: int("view_id", { unsigned: true })
      .notNull()
      .references(() => views.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 191 }).notNull(),
    key: varchar("key", { length: 64 }).notNull(),
    provider: mysqlEnum("provider", FORM_PROVIDERS).notNull(),
    formUrl: varchar("form_url", { length: 2000 }).notNull(),
    identifierKey: varchar("identifier_key", { length: 64 }).notNull(),
    prefill: json("prefill").$type<Record<string, string>>().notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("uq_view_form_key").on(t.viewId, t.key), uniqueIndex("uq_view_form_token").on(t.tokenHash)],
);

/** Saved messages. view_id NULL: usable in every view of the workspace; set: only in that view. */
export const emailTemplates = mysqlTable(
  "nf_email_templates",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    workspaceId: int("workspace_id", { unsigned: true })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    viewId: int("view_id", { unsigned: true }).references(() => views.id, { onDelete: "cascade" }),
    /** The form {{form_link}} points to; it belongs to the template's view. */
    formId: int("form_id", { unsigned: true }).references(() => viewForms.id, { onDelete: "set null" }),
    name: varchar("name", { length: 191 }).notNull(),
    channel: mysqlEnum("channel", CHANNELS).notNull().default("email"),
    subject: varchar("subject", { length: 500 }),
    body: text("body").notNull(),
    createdBy: int("created_by", { unsigned: true }).references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("idx_templates_ws").on(t.workspaceId, t.viewId)],
);

/** One execution of an action (email / sms / whatsapp) against a view. */
export const actionRuns = mysqlTable(
  "action_runs",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    viewId: int("view_id", { unsigned: true }).references(() => views.id, { onDelete: "set null" }),
    databaseId: int("database_id", { unsigned: true })
      .notNull()
      .references(() => databases.id, { onDelete: "cascade" }),
    /** Copied from the database, so the outbox lists a workspace's runs without a join. */
    workspaceId: int("workspace_id", { unsigned: true })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Who started the run. */
    userId: int("user_id", { unsigned: true }).references(() => users.id, { onDelete: "set null" }),
    /** The name the user gave the action, e.g. "December newsletter". */
    name: varchar("name", { length: 191 }).notNull().default(""),
    /** The template the message started from; the message itself is kept in config. */
    templateId: int("template_id", { unsigned: true }).references(() => emailTemplates.id, { onDelete: "set null" }),
    channel: mysqlEnum("channel", CHANNELS).notNull(),
    provider: varchar("provider", { length: 64 }).notNull(),
    /** "draft": saved with Save, not sent; it gets its audience, forms and provider when it is sent. */
    status: mysqlEnum("status", ["draft", "queued", "running", "completed", "failed"]).notNull().default("queued"),
    config: json("config").$type<ActionConfig>().notNull(),
    /** The view's filter and sorts at the moment the run was started, so later edits don't change a running send. */
    filter: json("filter").$type<FilterGroup>(),
    sorts: json("sorts").$type<SortRule[]>(),
    /** The view's row limit and parent scope at that moment, too. */
    rowLimit: int("row_limit", { unsigned: true }),
    scope: json("scope").$type<RowScope>(),
    total: int("total").notNull().default(0),
    sent: int("sent").notNull().default(0),
    failed: int("failed").notNull().default(0),
    skipped: int("skipped").notNull().default(0),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { mode: "string" }),
  },
  (t) => [index("idx_runs_view").on(t.viewId), index("idx_runs_ws").on(t.workspaceId, t.id)],
);

/** Per-recipient outcome of a run (the outbox). */
export const actionMessages = mysqlTable(
  "action_messages",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    runId: int("run_id", { unsigned: true })
      .notNull()
      .references(() => actionRuns.id, { onDelete: "cascade" }),
    recordId: bigint("record_id", { mode: "number", unsigned: true }),
    recipient: varchar("recipient", { length: 255 }),
    subject: varchar("subject", { length: 500 }),
    body: text("body"),
    status: mysqlEnum("status", ["sent", "failed", "skipped"]).notNull(),
    providerMessageId: varchar("provider_message_id", { length: 191 }),
    error: varchar("error", { length: 1000 }),
    createdAt: createdAt(),
  },
  (t) => [index("idx_messages_run").on(t.runId), uniqueIndex("uq_message_run_record").on(t.runId, t.recordId)],
);

export const ALL_TABLES = [
  actionMessages,
  actionRuns,
  emailTemplates,
  viewForms,
  viewCellValues,
  viewColumns,
  jobs,
  recordIndex,
  views,
  records,
  columns,
  databases,
  sessions,
  workspaceMembers,
  workspaces,
  users,
] as const;
