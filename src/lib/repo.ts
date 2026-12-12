import "server-only";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { columns as columnsT, databases, recordIndex, records, viewCellValues, viewColumns as viewColumnsT, viewForms, views as viewsT } from "@/db/schema";
import { db, type Tx } from "./db";
import { clearIndexRows, maintained, refreshIndexRows, jsonPath } from "./indexing";
import { uuidv7 } from "./uuid";
import { uuidSql } from "./uuid-sql";
import { badRequest, conflict, notFound } from "./errors";
import { columnNamesFromHeader } from "./column-type";
import { compileFilter, compileScope, compileSort, indexedSortColumn } from "./filters";
import type { CellInput, ColumnInput } from "./schemas";
import { emptyFilter, MAX_VIEW_COLUMNS, type RowScope, type CellValue, type Column, type ViewForm, type DatabaseDetail, type DatabaseSummary, type DataRecord, type FilterGroup, type RecordData, type SortRule, type View } from "./types";
import { parseValue, slugifyKey } from "./values";
import { scopeForStep } from "./row-scope";
import { combineFilters, splitFilter } from "./view-chain";
import { mergeViewData, stripColumnRefs } from "./view-columns";

// ---------- mapping ----------

type ColumnRow = typeof columnsT.$inferSelect;
type ViewRow = typeof viewsT.$inferSelect;
type ViewColumnRow = typeof viewColumnsT.$inferSelect;

const toColumn = (r: ColumnRow): Column => ({
  id: r.id,
  databaseId: r.databaseId,
  name: r.name,
  key: r.key,
  type: r.type,
  required: r.required,
  options: r.options ?? [],
  position: r.position,
  indexStatus: r.indexStatus,
  indexError: r.indexError,
});

const toView = (r: ViewRow, cols: Column[] = [], forms: ViewForm[] = []): View => ({
  id: r.id,
  databaseId: r.databaseId,
  name: r.name,
  filter: r.filter,
  sorts: r.sorts,
  parentViewId: r.parentViewId ?? null,
  parentFilter: r.parentFilter ?? null,
  rowLimit: r.rowLimit ?? null,
  parentScope: r.parentScope ?? null,
  columns: cols,
  forms,
});

export const toViewForm = (r: typeof viewForms.$inferSelect): ViewForm => ({
  id: r.id,
  viewId: r.viewId,
  name: r.name,
  key: r.key,
  provider: r.provider,
  formUrl: r.formUrl,
  identifierKey: r.identifierKey,
  prefill: r.prefill ?? {},
  createdAt: r.createdAt,
});

async function loadViewForms(viewIds: string[]): Promise<Map<string, ViewForm[]>> {
  const out = new Map<string, ViewForm[]>(viewIds.map((id) => [id, []]));
  if (!viewIds.length) return out;
  const rows = await db().select().from(viewForms).where(inArray(viewForms.viewId, viewIds)).orderBy(asc(viewForms.id));
  for (const r of rows) out.get(r.viewId)!.push(toViewForm(r));
  return out;
}

/** View columns look like database columns to filters, the grid and value parsing; they are never required or indexed. */
const toViewColumn = (r: ViewColumnRow, databaseId: string): Column => ({
  id: r.id,
  databaseId,
  viewId: r.viewId,
  name: r.name,
  key: r.key,
  type: r.type,
  required: false,
  options: r.options ?? [],
  position: r.position,
  indexStatus: "none",
  indexError: null,
});

const dedupe = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

// ---------- databases ----------

export async function listDatabases(workspaceId: string): Promise<DatabaseSummary[]> {
  const rows = await db()
    .select({
      id: databases.id,
      name: databases.name,
      description: databases.description,
      createdAt: databases.createdAt,
      // Fully qualified on purpose: Drizzle renders columns unqualified inside select(), and an
      // unqualified `id` in the subquery would bind to the subquery's own table.
      recordCount: sql<number>`(SELECT COUNT(*) FROM records r WHERE r.database_id = nf_databases.id)`,
      viewCount: sql<number>`(SELECT COUNT(*) FROM nf_views v WHERE v.database_id = nf_databases.id)`,
    })
    .from(databases)
    .where(eq(databases.workspaceId, workspaceId))
    .orderBy(desc(databases.updatedAt), desc(databases.id));
  return rows.map((r) => ({ ...r, recordCount: Number(r.recordCount), viewCount: Number(r.viewCount) }));
}

export async function getColumns(databaseId: string): Promise<Column[]> {
  const rows = await db()
    .select()
    .from(columnsT)
    .where(eq(columnsT.databaseId, databaseId))
    .orderBy(asc(columnsT.position), asc(columnsT.id));
  return rows.map(toColumn);
}

export async function getDatabase(id: string): Promise<DatabaseDetail> {
  const [row] = await db().select().from(databases).where(eq(databases.id, id));
  if (!row) throw notFound("Database not found");
  const [cols, vs] = await Promise.all([getColumns(id), listViews(id)]);
  return { id: row.id, name: row.name, description: row.description, columns: cols, views: vs };
}

function uniqueKey(name: string, taken: Set<string>): string {
  const base = slugifyKey(name);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  taken.add(key);
  return key;
}

async function insertColumn(tx: Tx, databaseId: string, col: ColumnInput, key: string, position: number) {
  await tx.insert(columnsT).values({
    databaseId,
    name: col.name,
    key,
    type: col.type,
    required: col.required,
    options: dedupe(col.options),
    position,
  });
}

export async function createDatabase(
  workspaceId: string,
  input: { name: string; description?: string | null; columns: ColumnInput[] },
): Promise<string> {
  const names = input.columns.map((c) => c.name.toLowerCase());
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw badRequest(`Column name "${dup}" is used twice`);
  const databaseId = await db().transaction(async (tx) => {
    const [{ id }] = await tx
      .insert(databases)
      .values({ workspaceId, name: input.name, description: input.description ?? null })
      .$returningId();
    const taken = new Set<string>();
    for (const [i, col] of input.columns.entries()) await insertColumn(tx, id, col, uniqueKey(col.name, taken), i);
    return id;
  });
  // Columns start without a lookup index; the user turns one on per column (src/lib/indexing.ts).
  return databaseId;
}

export async function updateDatabase(id: string, input: { name?: string; description?: string | null }) {
  await getDatabase(id);
  const set: Partial<typeof databases.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.description !== undefined) set.description = input.description;
  if (Object.keys(set).length) await db().update(databases).set(set).where(eq(databases.id, id));
}

const touch = (databaseId: string) =>
  db().update(databases).set({ updatedAt: sql`CURRENT_TIMESTAMP` }).where(eq(databases.id, databaseId));

// ---------- columns ----------

async function countRecords(databaseId: string, where?: SQL): Promise<number> {
  const [{ n }] = await db()
    .select({ n: count() })
    .from(records)
    .where(and(eq(records.databaseId, databaseId), where));
  return Number(n);
}

/** Every view column of a database, with its view's name (for clash checks between the two kinds of column). */
async function allViewColumns(databaseId: string) {
  return db()
    .select({ id: viewColumnsT.id, key: viewColumnsT.key, name: viewColumnsT.name, viewName: viewsT.name })
    .from(viewColumnsT)
    .innerJoin(viewsT, eq(viewsT.id, viewColumnsT.viewId))
    .where(eq(viewsT.databaseId, databaseId));
}

/** A database column is visible in every view, so its name can't be taken by any view's own column. */
async function assertNoViewColumnNamed(databaseId: string, name: string) {
  const clash = (await allViewColumns(databaseId)).find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (clash) throw badRequest(`A column named "${name}" already exists in the view "${clash.viewName}"`);
}

export async function addColumn(databaseId: string, col: ColumnInput): Promise<Column> {
  const existing = (await getDatabase(databaseId)).columns;
  if (existing.some((c) => c.name.toLowerCase() === col.name.toLowerCase())) {
    throw badRequest(`A column named "${col.name}" already exists`);
  }
  await assertNoViewColumnNamed(databaseId, col.name);
  if (col.required && (await countRecords(databaseId)) > 0) {
    throw badRequest("A new column can't be required while the database has rows");
  }
  const viewKeys = (await allViewColumns(databaseId)).map((c) => c.key);
  const key = uniqueKey(col.name, new Set([...existing.map((c) => c.key), ...viewKeys]));
  const position = existing.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  await db().transaction((tx) => insertColumn(tx, databaseId, col, key, position));
  return (await getColumns(databaseId)).find((c) => c.key === key)!;
}

/**
 * Text columns for a CSV header, for a database that has no columns yet: one per header position, names made
 * unique (also against the views' own columns) and keys that clash with nothing. Not saved: ids are "draft-N".
 */
export async function draftColumnsFromHeader(databaseId: string, header: string[]): Promise<Column[]> {
  const viewCols = await allViewColumns(databaseId);
  const names = columnNamesFromHeader(header, viewCols.map((c) => c.name));
  const taken = new Set(viewCols.map((c) => c.key));
  return names.map((name, i) => ({
    id: `draft-${i + 1}`,
    databaseId,
    name,
    key: uniqueKey(name, taken),
    type: "text" as const,
    required: false,
    options: [],
    position: i,
    indexStatus: "none" as const,
    indexError: null,
  }));
}

/** Saves the drafted columns, with their keys. 409 if the database got columns in the meantime. */
export async function createDraftColumns(databaseId: string, drafts: Column[]): Promise<Column[]> {
  await db().transaction(async (tx) => {
    await tx.select({ id: databases.id }).from(databases).where(eq(databases.id, databaseId)).for("update");
    const [{ n }] = await tx.select({ n: count() }).from(columnsT).where(eq(columnsT.databaseId, databaseId));
    if (Number(n) > 0) throw conflict("The database got columns while the file was being imported. Import it again.");
    for (const c of drafts) await insertColumn(tx, databaseId, { name: c.name, type: "text", required: false, options: [] }, c.key, c.position);
  });
  return getColumns(databaseId);
}

export async function updateColumn(
  databaseId: string,
  columnId: string,
  input: { name?: string; required?: boolean; options?: string[]; position?: number },
) {
  const cols = await getColumns(databaseId);
  const col = cols.find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  if (input.name && cols.some((c) => c.id !== columnId && c.name.toLowerCase() === input.name!.toLowerCase())) {
    throw badRequest(`A column named "${input.name}" already exists`);
  }
  if (input.name && input.name.toLowerCase() !== col.name.toLowerCase()) await assertNoViewColumnNamed(databaseId, input.name);
  if (input.options && col.type === "select" && dedupe(input.options).length === 0) {
    throw badRequest("Select columns need at least one option");
  }
  if (input.required && !col.required) {
    const raw = sql`JSON_EXTRACT(${records.data}, ${jsonPath(col.key)})`;
    const empty = await countRecords(databaseId, sql`(${raw} IS NULL OR JSON_TYPE(${raw}) = 'NULL' OR JSON_UNQUOTE(${raw}) = '')`);
    if (empty > 0) throw badRequest(`${empty} row(s) have no value for "${col.name}", so it can't be required yet`);
  }
  const set: Partial<typeof columnsT.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.required !== undefined) set.required = input.required;
  if (input.options !== undefined) set.options = dedupe(input.options);
  if (input.position !== undefined) set.position = input.position;
  if (Object.keys(set).length) await db().update(columnsT).set(set).where(eq(columnsT.id, columnId));
}

export async function deleteColumn(databaseId: string, columnId: string) {
  const col = (await getColumns(databaseId)).find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  if (col.indexStatus !== "none") await clearIndexRows(columnId); // in batches, not one giant cascade
  await db().transaction(async (tx) => {
    await tx.delete(columnsT).where(eq(columnsT.id, columnId));
    await tx
      .update(records)
      .set({ data: sql`JSON_REMOVE(${records.data}, ${jsonPath(col.key)})` })
      .where(eq(records.databaseId, databaseId));
    // Drop filter conditions and sorts that referenced the column from saved views.
    for (const v of await tx.select().from(viewsT).where(eq(viewsT.databaseId, databaseId))) {
      await tx.update(viewsT).set(stripColumnRefs(v.filter, v.sorts, [col.key])).where(eq(viewsT.id, v.id));
    }
  });
}

// ---------- records ----------

/** Validates input against the column definitions. Returns stored data or per-column errors. */
export function validateRecord(
  cols: Column[],
  input: Record<string, unknown>,
  { partial = false } = {},
): { data: RecordData; errors: Record<string, string> } {
  const data: RecordData = {};
  const errors: Record<string, string> = {};
  const known = new Set(cols.map((c) => c.key));
  for (const key of Object.keys(input)) if (!known.has(key)) errors[key] = "is not a column of this database";
  for (const col of cols) {
    if (partial && !(col.key in input)) continue;
    const r = parseValue(col, input[col.key]);
    if (r.ok) data[col.key] = r.value;
    else errors[col.key] = `${col.name} ${r.error}`;
  }
  return { data, errors };
}

/** Row counts above this are reported as "100,000+" instead of being counted exactly. */
export const DEFAULT_MAX_COUNT = 10_000;
const maxCount = () => Number(process.env.NFILTER_COUNT_CAP) || DEFAULT_MAX_COUNT;

/** Counts matching rows, stopping at MAX_COUNT + 1 so huge tables don't need a full scan. */
async function cappedCount(where: SQL | undefined): Promise<{ total: number; totalCapped: boolean }> {
  const inner = db()
    .select({ one: sql<number>`1`.as("one") })
    .from(records)
    .where(where)
    .limit(maxCount() + 1)
    .as("capped");
  const [{ n }] = await db().select({ n: count() }).from(inner);
  const total = Number(n);
  return { total: Math.min(total, maxCount()), totalCapped: total > maxCount() };
}

/** The scopes a query of a view stays inside: its parent's rows (for a step of a limited view). */
const viewScopes = (view: View | null): RowScope[] => (view?.parentScope ? [view.parentScope] : []);

export interface QueryResult {
  records: DataRecord[];
  /** null when includeTotal was false */
  total: number | null;
  /** true when the real number of matches is larger than `total` */
  totalCapped: boolean;
}

export async function queryRecords(
  databaseId: string,
  opts: {
    filter?: FilterGroup;
    sorts?: SortRule[];
    page?: number;
    pageSize?: number;
    /** false skips counting */
    includeTotal?: boolean;
    /** true returns only the count (no rows), so the grid can show rows first and the count when it is ready */
    countOnly?: boolean;
    /** Read the rows for this view: its own columns can be filtered and sorted on, and come back in `viewData`. */
    viewId?: string | null;
    /** Keep only the first N rows of `filter` in `sorts` order (a view's row limit). */
    limit?: number | null;
    /** Further sets of rows to stay inside. Default: the view's parent scope, if any. */
    scopes?: RowScope[];
  },
): Promise<QueryResult> {
  const view = opts.viewId ? await viewOf(databaseId, opts.viewId) : null;
  const viewCols = view?.columns ?? [];
  const cols = [...(await getColumns(databaseId)), ...viewCols];
  const filter = compileFilter(opts.filter, cols);
  const scopes = [...(opts.scopes ?? viewScopes(view))];
  // A limit makes the rows "the first N matches": as a scope, counts and paging stay right on every path.
  if (opts.limit != null) scopes.push({ filter: opts.filter ?? emptyFilter(), sorts: opts.sorts ?? [], limit: opts.limit, scope: scopes[0] ?? null });
  const scoped = opts.limit != null ? scopes.slice(-1) : scopes;
  const where = and(eq(records.databaseId, databaseId), filter, ...scoped.map((s) => compileScope(s, databaseId, cols)));
  const pageSize = opts.pageSize ?? 50;
  const offset = ((opts.page ?? 1) - 1) * pageSize;
  const fields = { id: records.id, data: records.data, createdAt: records.createdAt };

  if (opts.countOnly) {
    return { records: [], ...(await cappedCount(where)) };
  }

  const via = indexedSortColumn(opts.sorts, cols);
  const dir = via?.direction === "desc" ? desc : asc;
  const rowsPromise = via
    ? // Read the column's index in order and look rows up by id. Without a filter that stops after one page;
      // with one, MySQL chooses the plan (a forced index walk would be slow for rare matches).
      db()
        .select(fields)
        .from(recordIndex, filter ? undefined : { forceIndex: [via.col.type === "number" ? "idx_ri_num" : "idx_ri_str"] })
        .innerJoin(records, eq(records.id, recordIndex.recordId))
        .where(and(eq(recordIndex.columnId, via.col.id), where))
        .orderBy(
          dir(via.col.type === "number" ? recordIndex.num : recordIndex.str),
          ...(opts.sorts!.length === 1 ? [dir(recordIndex.recordId)] : compileSort(opts.sorts!.slice(1), cols)),
        )
        .limit(pageSize)
        .offset(offset)
    : db()
        .select(fields)
        .from(records)
        .where(where)
        .orderBy(...compileSort(opts.sorts, cols))
        .limit(pageSize)
        .offset(offset);

  const [rows, counted] = await Promise.all([
    rowsPromise,
    opts.includeTotal === false ? Promise.resolve({ total: null, totalCapped: false }) : cappedCount(where),
  ]);
  const out: DataRecord[] = rows;
  if (opts.viewId) await attachViewData(out, viewCols);
  return { records: out, ...counted };
}

/** The view, checking that it belongs to the database. */
async function viewOf(databaseId: string, viewId: string): Promise<View> {
  const view = await getView(viewId);
  if (view.databaseId !== databaseId) throw notFound("View not found");
  return view;
}

/** Fills `viewData` (every view column, null when unset) for a page of rows. */
async function attachViewData(rows: DataRecord[], viewCols: Column[]) {
  for (const r of rows) r.viewData = Object.fromEntries(viewCols.map((c) => [c.key, null]));
  if (!rows.length || !viewCols.length) return;
  const byId = new Map(viewCols.map((c) => [c.id, c.key]));
  const values = await db()
    .select()
    .from(viewCellValues)
    .where(
      and(
        inArray(viewCellValues.columnId, [...byId.keys()]),
        inArray(
          viewCellValues.recordId,
          rows.map((r) => r.id),
        ),
      ),
    );
  const byRecord = new Map(rows.map((r) => [r.id, r]));
  for (const v of values) byRecord.get(v.recordId)!.viewData![byId.get(v.columnId)!] = v.value;
}

/**
 * Streams every record matching a filter in batches (used by export and actions). With a view, its own
 * columns' values are folded into each record's `data`.
 */
export async function* iterateRecords(
  databaseId: string,
  filter: FilterGroup | undefined,
  sorts: SortRule[] | undefined,
  {
    batchSize = 500,
    viewId = null,
    limit = null,
    scopes,
  }: { batchSize?: number; viewId?: string | null; limit?: number | null; scopes?: RowScope[] } = {},
): AsyncGenerator<DataRecord[]> {
  for (let page = 1; ; page++) {
    const { records: batch } = await queryRecords(databaseId, { filter, sorts, page, pageSize: batchSize, includeTotal: false, viewId, limit, scopes });
    if (batch.length) yield batch.map(mergeViewData);
    if (batch.length < batchSize) return;
  }
}

export async function createRecord(databaseId: string, input: Record<string, unknown>): Promise<DataRecord> {
  const cols = await getColumns(databaseId);
  if (!cols.length) throw notFound("Database not found");
  const { data, errors } = validateRecord(cols, input);
  if (Object.keys(errors).length) throw badRequest("Some values are invalid", { fields: errors });
  const id = await db().transaction(async (tx) => {
    const [{ id }] = await tx.insert(records).values({ databaseId, data }).$returningId();
    await refreshIndexRows(tx, cols, eq(records.id, id)!);
    return id;
  });
  await touch(databaseId);
  return { id, data, createdAt: new Date().toISOString() };
}

export async function updateRecord(databaseId: string, recordId: string, input: Record<string, unknown>) {
  const cols = await getColumns(databaseId);
  const { data, errors } = validateRecord(cols, input, { partial: true });
  if (Object.keys(errors).length) throw badRequest("Some values are invalid", { fields: errors });
  const entries = Object.entries(data);
  if (!entries.length) return;
  const pairs = sql.join(
    entries.map(([k, v]) => sql`${jsonPath(k)}, CAST(${JSON.stringify(v)} AS JSON)`),
    sql`, `,
  );
  await db().transaction(async (tx) => {
    const [res] = await tx
      .update(records)
      .set({ data: sql`JSON_SET(${records.data}, ${pairs})` })
      .where(and(eq(records.id, recordId), eq(records.databaseId, databaseId)));
    if (!res.affectedRows) throw notFound("Row not found");
    const changed = new Set(Object.keys(data));
    await refreshIndexRows(tx, cols.filter((c) => changed.has(c.key)), eq(records.id, recordId)!);
  });
}

export async function deleteRecords(databaseId: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const [res] = await db()
    .delete(records)
    .where(and(eq(records.databaseId, databaseId), inArray(records.id, ids)));
  return res.affectedRows;
}

export async function insertRecords(databaseId: string, rows: RecordData[]): Promise<number> {
  const cols = await getColumns(databaseId);
  await db().transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += 500) {
      // Ids are made here (UUIDv7, increasing), so the batch's rows are known exactly for the index refresh.
      const batch = rows.slice(i, i + 500).map((data) => ({ id: uuidv7(), databaseId, data }));
      await tx.insert(records).values(batch);
      if (maintained(cols).length) {
        await refreshIndexRows(tx, cols, and(eq(records.databaseId, databaseId), inArray(records.id, batch.map((r) => r.id)))!);
      }
    }
  });
  await touch(databaseId);
  return rows.length;
}

// ---------- views ----------

async function loadViewColumns(viewIds: string[], databaseId: string): Promise<Map<string, Column[]>> {
  const out = new Map<string, Column[]>(viewIds.map((id) => [id, []]));
  if (!viewIds.length) return out;
  const rows = await db()
    .select()
    .from(viewColumnsT)
    .where(inArray(viewColumnsT.viewId, viewIds))
    .orderBy(asc(viewColumnsT.position), asc(viewColumnsT.id));
  for (const r of rows) out.get(r.viewId)!.push(toViewColumn(r, databaseId));
  return out;
}

export async function listViews(databaseId: string): Promise<View[]> {
  const rows = await db().select().from(viewsT).where(eq(viewsT.databaseId, databaseId)).orderBy(asc(viewsT.id));
  const ids = rows.map((r) => r.id);
  const [cols, forms] = await Promise.all([loadViewColumns(ids, databaseId), loadViewForms(ids)]);
  return rows.map((r) => toView(r, cols.get(r.id), forms.get(r.id)));
}

export async function getView(viewId: string): Promise<View> {
  const [row] = await db().select().from(viewsT).where(eq(viewsT.id, viewId));
  if (!row) throw notFound("View not found");
  const [cols, forms] = await Promise.all([loadViewColumns([row.id], row.databaseId), loadViewForms([row.id])]);
  return toView(row, cols.get(row.id), forms.get(row.id));
}

/** Compiles once to reject filters that reference unknown columns before saving. */
async function checkFilter(databaseId: string, filter?: FilterGroup, sorts?: SortRule[], viewCols: Column[] = []) {
  const cols = [...(await getColumns(databaseId)), ...viewCols];
  compileFilter(filter, cols);
  compileSort(sorts, cols);
}

export interface NewView {
  name: string;
  filter: FilterGroup;
  sorts: SortRule[];
  /** Keep only the first N rows (null or absent: every row). */
  rowLimit?: number | null;
  /** Make the view as the next step of this one: it inherits its filter, and by default its columns. */
  fromViewId?: string;
  /** Copy the source view's own columns (default true). */
  carryColumns?: boolean;
  /** Also copy their values for every row, as a snapshot (default true). */
  copyValues?: boolean;
}

/**
 * Creates a view. With `fromViewId` it is the next step of that view: its filter is the source view's filter
 * (locked) AND `filter` (this step's conditions), and it gets copies of the source view's own columns with the
 * same keys (so conditions, sorts and placeholders on them keep working), optionally with their values.
 * The copies are independent: later changes to either view don't reach the other.
 */
export async function createView(databaseId: string, input: NewView) {
  await getDatabase(databaseId);
  const { fromViewId, carryColumns = true, copyValues = true, ...fields } = input;
  if (fromViewId === undefined) {
    await checkFilter(databaseId, fields.filter, fields.sorts);
    const [{ id }] = await db().insert(viewsT).values({ databaseId, ...fields }).$returningId();
    return getView(id);
  }
  const source = await getView(fromViewId);
  if (source.databaseId !== databaseId) throw badRequest("That view belongs to another database");
  const filter = combineFilters(source.filter, fields.filter);
  const sourceKeys = source.columns.map((c) => c.key);
  if (!carryColumns && JSON.stringify(stripColumnRefs(filter, fields.sorts, sourceKeys)) !== JSON.stringify({ filter, sorts: fields.sorts })) {
    throw badRequest(`"${source.name}" filters or sorts on its own columns, so they have to be carried over`);
  }
  await checkFilter(databaseId, filter, fields.sorts, carryColumns ? source.columns : []);
  const id = await db().transaction(async (tx) => {
    const [{ id }] = await tx
      .insert(viewsT)
      .values({
        databaseId,
        name: fields.name,
        filter,
        sorts: fields.sorts,
        rowLimit: fields.rowLimit ?? null,
        parentViewId: source.id,
        parentFilter: source.filter,
        // A limited view's step stays inside its rows (its first N), not just inside its filter.
        parentScope: scopeForStep(source),
      })
      .$returningId();
    if (carryColumns && source.columns.length) {
      // A view has at most MAX_VIEW_COLUMNS columns: copied one row each, with new ids made here.
      await tx.insert(viewColumnsT).values(
        source.columns.map((c) => ({ viewId: id, name: c.name, key: c.key, type: c.type, options: c.options, position: c.position })),
      );
      if (copyValues) {
        // Set-based, so a column with values for every row of a big table is still one statement.
        await tx.execute(sql`INSERT INTO nf_view_cell_values (column_id, record_id, value)
          SELECT n.id, v.record_id, v.value
          FROM nf_view_cell_values v
          JOIN nf_view_columns o ON o.id = v.column_id
          JOIN nf_view_columns n ON n.view_id = ${uuidSql(id)} AND n.\`key\` = o.\`key\`
          WHERE o.view_id = ${uuidSql(source.id)}`);
      }
    }
    return id;
  });
  return getView(id);
}

export async function updateView(
  viewId: string,
  input: { name?: string; filter?: FilterGroup; sorts?: SortRule[]; rowLimit?: number | null },
): Promise<View> {
  const view = await getView(viewId);
  // A step's inherited conditions are locked: a new filter must still start with them.
  if (input.filter && view.parentFilter && !splitFilter(input.filter, view.parentFilter).inherited) {
    throw badRequest("The conditions inherited from the earlier step can't be changed");
  }
  await checkFilter(view.databaseId, input.filter, input.sorts, view.columns);
  const set: Partial<typeof viewsT.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.filter !== undefined) set.filter = input.filter;
  if (input.sorts !== undefined) set.sorts = input.sorts;
  if (input.rowLimit !== undefined) set.rowLimit = input.rowLimit;
  if (Object.keys(set).length) await db().update(viewsT).set(set).where(eq(viewsT.id, viewId));
  return getView(viewId);
}

// ---------- view columns ----------

export async function addViewColumn(viewId: string, col: ColumnInput): Promise<Column> {
  const view = await getView(viewId);
  if (col.required) throw badRequest("View columns can't be required");
  if (view.columns.length >= MAX_VIEW_COLUMNS) throw badRequest(`A view can have at most ${MAX_VIEW_COLUMNS} columns of its own`);
  const dbCols = await getColumns(view.databaseId);
  const clash = [...dbCols, ...view.columns].find((c) => c.name.toLowerCase() === col.name.toLowerCase());
  if (clash) throw badRequest(`A column named "${col.name}" already exists`);
  // Unique against the database's keys too, so a key always means one column while the view is open.
  const key = uniqueKey(col.name, new Set([...dbCols, ...view.columns].map((c) => c.key)));
  const position = view.columns.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  const [{ id }] = await db()
    .insert(viewColumnsT)
    .values({ viewId, name: col.name, key, type: col.type, options: dedupe(col.options), position })
    .$returningId();
  return (await getView(viewId)).columns.find((c) => c.id === id)!;
}

export async function updateViewColumn(
  viewId: string,
  columnId: string,
  input: { name?: string; required?: boolean; options?: string[]; position?: number },
): Promise<Column> {
  const view = await getView(viewId);
  const col = view.columns.find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  if (input.required) throw badRequest("View columns can't be required");
  if (input.name && input.name.toLowerCase() !== col.name.toLowerCase()) {
    const others = [...(await getColumns(view.databaseId)), ...view.columns.filter((c) => c.id !== columnId)];
    if (others.some((c) => c.name.toLowerCase() === input.name!.toLowerCase())) {
      throw badRequest(`A column named "${input.name}" already exists`);
    }
  }
  if (input.options && col.type === "select" && dedupe(input.options).length === 0) {
    throw badRequest("Select columns need at least one option");
  }
  const set: Partial<typeof viewColumnsT.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.options !== undefined) set.options = dedupe(input.options);
  if (input.position !== undefined) set.position = input.position;
  if (Object.keys(set).length) await db().update(viewColumnsT).set(set).where(eq(viewColumnsT.id, columnId));
  return (await getView(viewId)).columns.find((c) => c.id === columnId)!;
}

/** Deletes a view column, its values (cascade) and the view's filter conditions and sorts on it. */
export async function deleteViewColumn(viewId: string, columnId: string) {
  const view = await getView(viewId);
  const col = view.columns.find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  await db().transaction(async (tx) => {
    await tx.delete(viewColumnsT).where(eq(viewColumnsT.id, columnId));
    await tx.update(viewsT).set(stripColumnRefs(view.filter, view.sorts, [col.key])).where(eq(viewsT.id, viewId));
  });
}

/**
 * Sets values of the view's own columns. Every cell is validated first (by its column's type) and nothing is
 * saved if any is invalid. An empty value clears the cell.
 */
export async function setViewCells(viewId: string, cells: CellInput[]): Promise<number> {
  const view = await getView(viewId);
  const byKey = new Map(view.columns.map((c) => [c.key, c]));
  const errors: Record<string, string> = {};
  const parsed: { columnId: string; recordId: string; value: CellValue }[] = [];
  for (const [i, cell] of cells.entries()) {
    const col = byKey.get(cell.columnKey);
    if (!col) {
      errors[`${i}.${cell.columnKey}`] = `"${cell.columnKey}" is not a column of this view`;
      continue;
    }
    const r = parseValue(col, cell.value);
    if (!r.ok) errors[`${i}.${cell.columnKey}`] = `${col.name} ${r.error}`;
    else parsed.push({ columnId: col.id, recordId: cell.recordId, value: r.value });
  }
  if (Object.keys(errors).length) throw badRequest("Some values are invalid", { fields: errors });

  const ids = [...new Set(parsed.map((p) => p.recordId))];
  const found = await db()
    .select({ id: records.id })
    .from(records)
    .where(and(eq(records.databaseId, view.databaseId), inArray(records.id, ids)));
  if (found.length !== ids.length) throw notFound("Row not found");

  await db().transaction(async (tx) => {
    for (const p of parsed) {
      const where = and(eq(viewCellValues.columnId, p.columnId), eq(viewCellValues.recordId, p.recordId));
      if (p.value === null || p.value === "") await tx.delete(viewCellValues).where(where);
      else
        await tx
          .insert(viewCellValues)
          .values(p)
          .onDuplicateKeyUpdate({ set: { value: sql`VALUES(${sql.identifier("value")})` } });
    }
  });
  return parsed.length;
}
