import "server-only";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { exec, query, transaction } from "./db";
import { badRequest, notFound } from "./errors";
import { compileFilter, compileSort } from "./filters";
import type { ColumnInput } from "./schemas";
import type {
  CellValue,
  Column,
  DatabaseDetail,
  DatabaseSummary,
  DataRecord,
  FilterGroup,
  RecordData,
  SortRule,
  View,
} from "./types";
import { parseValue, slugifyKey } from "./values";

// ---------- mapping ----------

const json = <T>(v: unknown, fallback: T): T => {
  if (v === null || v === undefined) return fallback;
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
};

function toColumn(r: RowDataPacket): Column {
  return {
    id: r.id,
    databaseId: r.database_id,
    name: r.name,
    key: r.key,
    type: r.type,
    required: !!r.required,
    options: json<string[]>(r.options, []),
    position: r.position,
  };
}

function toView(r: RowDataPacket): View {
  return {
    id: r.id,
    databaseId: r.database_id,
    name: r.name,
    filter: json<FilterGroup>(r.filter, { type: "group", conjunction: "and", children: [] }),
    sorts: json<SortRule[]>(r.sorts, []),
  };
}

function toRecord(r: RowDataPacket): DataRecord {
  return { id: Number(r.id), data: json<RecordData>(r.data, {}), createdAt: r.created_at };
}

// ---------- databases ----------

export async function listDatabases(): Promise<DatabaseSummary[]> {
  const rows = await query(
    `SELECT d.id, d.name, d.description, d.created_at,
       (SELECT COUNT(*) FROM nf_records r WHERE r.database_id = d.id) AS record_count,
       (SELECT COUNT(*) FROM nf_views v WHERE v.database_id = d.id) AS view_count
     FROM nf_databases d ORDER BY d.updated_at DESC, d.id DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    createdAt: r.created_at,
    recordCount: Number(r.record_count),
    viewCount: Number(r.view_count),
  }));
}

export async function getColumns(databaseId: number): Promise<Column[]> {
  const rows = await query("SELECT * FROM nf_columns WHERE database_id = ? ORDER BY position, id", [databaseId]);
  return rows.map(toColumn);
}

export async function getDatabase(id: number): Promise<DatabaseDetail> {
  const [db] = await query("SELECT * FROM nf_databases WHERE id = ?", [id]);
  if (!db) throw notFound("Database not found");
  const [columns, views] = await Promise.all([getColumns(id), listViews(id)]);
  return { id: db.id, name: db.name, description: db.description, columns, views };
}

function uniqueKey(name: string, taken: Set<string>): string {
  const base = slugifyKey(name);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  taken.add(key);
  return key;
}

async function insertColumn(
  conn: PoolConnection,
  databaseId: number,
  col: ColumnInput,
  key: string,
  position: number,
): Promise<void> {
  await conn.query(
    "INSERT INTO nf_columns (database_id, name, `key`, type, required, options, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [databaseId, col.name, key, col.type, col.required ? 1 : 0, JSON.stringify(dedupe(col.options)), position],
  );
}

const dedupe = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export async function createDatabase(input: {
  name: string;
  description?: string | null;
  columns: ColumnInput[];
}): Promise<number> {
  const names = input.columns.map((c) => c.name.toLowerCase());
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw badRequest(`Column name "${dup}" is used twice`);
  return transaction(async (conn) => {
    const [res] = await conn.query("INSERT INTO nf_databases (name, description) VALUES (?, ?)", [
      input.name,
      input.description ?? null,
    ]);
    const id = (res as { insertId: number }).insertId;
    const taken = new Set<string>();
    for (const [i, col] of input.columns.entries()) {
      await insertColumn(conn, id, col, uniqueKey(col.name, taken), i);
    }
    return id;
  });
}

export async function updateDatabase(id: number, input: { name?: string; description?: string | null }) {
  await getDatabase(id);
  const sets: string[] = [];
  const params: unknown[] = [];
  if (input.name !== undefined) {
    sets.push("name = ?");
    params.push(input.name);
  }
  if (input.description !== undefined) {
    sets.push("description = ?");
    params.push(input.description);
  }
  if (sets.length) await exec(`UPDATE nf_databases SET ${sets.join(", ")} WHERE id = ?`, [...params, id]);
}

export async function deleteDatabase(id: number) {
  const res = await exec("DELETE FROM nf_databases WHERE id = ?", [id]);
  if (!res.affectedRows) throw notFound("Database not found");
}

// ---------- columns ----------

export async function addColumn(databaseId: number, col: ColumnInput): Promise<Column> {
  const columns = (await getDatabase(databaseId)).columns;
  if (columns.some((c) => c.name.toLowerCase() === col.name.toLowerCase())) {
    throw badRequest(`A column named "${col.name}" already exists`);
  }
  if (col.required) {
    const [{ n }] = await query("SELECT COUNT(*) AS n FROM nf_records WHERE database_id = ?", [databaseId]);
    if (Number(n) > 0) throw badRequest("A new column can't be required while the database has rows");
  }
  const key = uniqueKey(col.name, new Set(columns.map((c) => c.key)));
  const position = columns.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  await transaction((conn) => insertColumn(conn, databaseId, col, key, position));
  return (await getColumns(databaseId)).find((c) => c.key === key)!;
}

export async function updateColumn(
  databaseId: number,
  columnId: number,
  input: { name?: string; required?: boolean; options?: string[]; position?: number },
) {
  const columns = await getColumns(databaseId);
  const col = columns.find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  if (input.name && columns.some((c) => c.id !== columnId && c.name.toLowerCase() === input.name!.toLowerCase())) {
    throw badRequest(`A column named "${input.name}" already exists`);
  }
  if (input.options && col.type === "select" && dedupe(input.options).length === 0) {
    throw badRequest("Select columns need at least one option");
  }
  if (input.required && !col.required) {
    const [{ n }] = await query(
      `SELECT COUNT(*) AS n FROM nf_records WHERE database_id = ? AND
        (JSON_EXTRACT(data, ?) IS NULL OR JSON_TYPE(JSON_EXTRACT(data, ?)) = 'NULL' OR JSON_UNQUOTE(JSON_EXTRACT(data, ?)) = '')`,
      [databaseId, ...Array(3).fill(`$."${col.key}"`)],
    );
    if (Number(n) > 0) throw badRequest(`${n} row(s) have no value for "${col.name}", so it can't be required yet`);
  }
  const sets: string[] = [];
  const params: unknown[] = [];
  if (input.name !== undefined) {
    sets.push("name = ?");
    params.push(input.name);
  }
  if (input.required !== undefined) {
    sets.push("required = ?");
    params.push(input.required ? 1 : 0);
  }
  if (input.options !== undefined) {
    sets.push("options = ?");
    params.push(JSON.stringify(dedupe(input.options)));
  }
  if (input.position !== undefined) {
    sets.push("position = ?");
    params.push(input.position);
  }
  if (sets.length) await exec(`UPDATE nf_columns SET ${sets.join(", ")} WHERE id = ?`, [...params, columnId]);
}

export async function deleteColumn(databaseId: number, columnId: number) {
  const col = (await getColumns(databaseId)).find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  await transaction(async (conn) => {
    await conn.query("DELETE FROM nf_columns WHERE id = ?", [columnId]);
    await conn.query("UPDATE nf_records SET data = JSON_REMOVE(data, ?) WHERE database_id = ?", [
      `$."${col.key}"`,
      databaseId,
    ]);
  });
  // Drop filter conditions and sorts that referenced the column from saved views.
  for (const view of await listViews(databaseId)) {
    const strip = (g: FilterGroup): FilterGroup => ({
      ...g,
      children: g.children
        .filter((c) => c.type === "group" || c.columnKey !== col.key)
        .map((c) => (c.type === "group" ? strip(c) : c)),
    });
    await exec("UPDATE nf_views SET filter = ?, sorts = ? WHERE id = ?", [
      JSON.stringify(strip(view.filter)),
      JSON.stringify(view.sorts.filter((s) => s.columnKey !== col.key)),
      view.id,
    ]);
  }
}

// ---------- records ----------

/** Validates input against the column definitions. Returns stored data or per-column errors. */
export function validateRecord(
  columns: Column[],
  input: Record<string, unknown>,
  { partial = false } = {},
): { data: RecordData; errors: Record<string, string> } {
  const data: RecordData = {};
  const errors: Record<string, string> = {};
  const known = new Set(columns.map((c) => c.key));
  for (const key of Object.keys(input)) if (!known.has(key)) errors[key] = "is not a column of this database";
  for (const col of columns) {
    if (partial && !(col.key in input)) continue;
    const r = parseValue(col, input[col.key]);
    if (r.ok) data[col.key] = r.value;
    else errors[col.key] = `${col.name} ${r.error}`;
  }
  return { data, errors };
}

export async function queryRecords(
  databaseId: number,
  opts: { filter?: FilterGroup; sorts?: SortRule[]; page?: number; pageSize?: number },
): Promise<{ records: DataRecord[]; total: number }> {
  const columns = await getColumns(databaseId);
  const where = compileFilter(opts.filter, columns);
  const order = compileSort(opts.sorts, columns);
  const pageSize = opts.pageSize ?? 50;
  const offset = ((opts.page ?? 1) - 1) * pageSize;
  const [rows, [{ total }]] = await Promise.all([
    query(
      `SELECT id, data, created_at FROM nf_records WHERE database_id = ? AND ${where.sql}
       ORDER BY ${order.sql} LIMIT ? OFFSET ?`,
      [databaseId, ...where.params, ...order.params, pageSize, offset],
    ),
    query(`SELECT COUNT(*) AS total FROM nf_records WHERE database_id = ? AND ${where.sql}`, [
      databaseId,
      ...where.params,
    ]),
  ]);
  return { records: rows.map(toRecord), total: Number(total) };
}

/** Streams every record matching a filter in batches (used by export and actions). */
export async function* iterateRecords(
  databaseId: number,
  filter: FilterGroup | undefined,
  sorts: SortRule[] | undefined,
  batchSize = 500,
): AsyncGenerator<DataRecord[]> {
  for (let page = 1; ; page++) {
    const { records } = await queryRecords(databaseId, { filter, sorts, page, pageSize: batchSize });
    if (records.length) yield records;
    if (records.length < batchSize) return;
  }
}

export async function createRecord(databaseId: number, input: Record<string, unknown>): Promise<DataRecord> {
  const columns = await getColumns(databaseId);
  if (!columns.length) throw notFound("Database not found");
  const { data, errors } = validateRecord(columns, input);
  if (Object.keys(errors).length) throw badRequest("Some values are invalid", { fields: errors });
  const res = await exec("INSERT INTO nf_records (database_id, data) VALUES (?, ?)", [databaseId, JSON.stringify(data)]);
  await touch(databaseId);
  return { id: res.insertId, data, createdAt: new Date().toISOString() };
}

export async function updateRecord(databaseId: number, recordId: number, input: Record<string, unknown>) {
  const columns = await getColumns(databaseId);
  const { data, errors } = validateRecord(columns, input, { partial: true });
  if (Object.keys(errors).length) throw badRequest("Some values are invalid", { fields: errors });
  const entries = Object.entries(data);
  if (!entries.length) return;
  const res = await exec(
    `UPDATE nf_records SET data = JSON_SET(data, ${entries.map(() => "?, CAST(? AS JSON)").join(", ")})
     WHERE id = ? AND database_id = ?`,
    [...entries.flatMap(([k, v]) => [`$."${k}"`, JSON.stringify(v)]), recordId, databaseId],
  );
  if (!res.affectedRows) throw notFound("Row not found");
}

export async function deleteRecords(databaseId: number, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const res = await exec(`DELETE FROM nf_records WHERE database_id = ? AND id IN (?)`, [databaseId, ids]);
  return res.affectedRows;
}

export async function insertRecords(databaseId: number, rows: RecordData[]): Promise<number> {
  await transaction(async (conn) => {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await conn.query("INSERT INTO nf_records (database_id, data) VALUES ?", [
        chunk.map((d) => [databaseId, JSON.stringify(d)]),
      ]);
    }
  });
  await touch(databaseId);
  return rows.length;
}

const touch = (databaseId: number) =>
  exec("UPDATE nf_databases SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [databaseId]);

// ---------- views ----------

export async function listViews(databaseId: number): Promise<View[]> {
  const rows = await query("SELECT * FROM nf_views WHERE database_id = ? ORDER BY id", [databaseId]);
  return rows.map(toView);
}

export async function getView(viewId: number): Promise<View> {
  const [row] = await query("SELECT * FROM nf_views WHERE id = ?", [viewId]);
  if (!row) throw notFound("View not found");
  return toView(row);
}

/** Compiles once to reject filters that reference unknown columns before saving. */
async function checkFilter(databaseId: number, filter?: FilterGroup, sorts?: SortRule[]) {
  const columns = await getColumns(databaseId);
  compileFilter(filter, columns);
  compileSort(sorts, columns);
}

export async function createView(databaseId: number, input: { name: string; filter: FilterGroup; sorts: SortRule[] }) {
  await getDatabase(databaseId);
  await checkFilter(databaseId, input.filter, input.sorts);
  const res = await exec("INSERT INTO nf_views (database_id, name, filter, sorts) VALUES (?, ?, ?, ?)", [
    databaseId,
    input.name,
    JSON.stringify(input.filter),
    JSON.stringify(input.sorts),
  ]);
  return getView(res.insertId);
}

export async function updateView(
  viewId: number,
  input: { name?: string; filter?: FilterGroup; sorts?: SortRule[] },
): Promise<View> {
  const view = await getView(viewId);
  await checkFilter(view.databaseId, input.filter, input.sorts);
  const sets: string[] = [];
  const params: unknown[] = [];
  if (input.name !== undefined) {
    sets.push("name = ?");
    params.push(input.name);
  }
  if (input.filter !== undefined) {
    sets.push("filter = ?");
    params.push(JSON.stringify(input.filter));
  }
  if (input.sorts !== undefined) {
    sets.push("sorts = ?");
    params.push(JSON.stringify(input.sorts));
  }
  if (sets.length) await exec(`UPDATE nf_views SET ${sets.join(", ")} WHERE id = ?`, [...params, viewId]);
  return getView(viewId);
}

export async function deleteView(viewId: number) {
  const res = await exec("DELETE FROM nf_views WHERE id = ?", [viewId]);
  if (!res.affectedRows) throw notFound("View not found");
}

export type { CellValue };
