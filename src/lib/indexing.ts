import "server-only";
import { and, asc, eq, gt, sql, type SQL } from "drizzle-orm";
import { columns, records } from "@/db/schema";
import { db, type Db, type Tx } from "./db";
import { badRequest, notFound } from "./errors";
import { enqueue } from "./jobs";
import { INDEXABLE_TYPES, isIndexable } from "./indexable";
import type { Column } from "./types";

/**
 * Column indexes.
 *
 * Row values live in records.data (JSON), which MySQL can't index. For columns that are indexed we also
 * keep one row per record in record_index with the value in a typed, indexed form. Filters and sorts on an
 * indexed column read that table instead of parsing JSON, so they stay fast at millions of rows.
 *
 * The index values are always computed by the SQL below (never in JS), both when backfilling an existing
 * column and when rows are written, so the two paths can't disagree.
 */

/** Columns indexed per database. Each one costs a row per record in record_index. */
export const MAX_INDEXED_PER_DATABASE = 20;
export const STR_LENGTH = 255;
const BACKFILL_BATCH = 20_000;

export { INDEXABLE_TYPES, isIndexable };
export const jsonPath = (key: string) => `$."${key}"`;

type Executor = Db | Tx;

/** (num, str, trunc) SQL expressions for a column, read from the record's JSON. */
export function valueExpressions(col: Pick<Column, "key" | "type">): { num: SQL; str: SQL; trunc: SQL } {
  const raw = sql`JSON_EXTRACT(${records.data}, ${jsonPath(col.key)})`;
  const asString = sql`IF(JSON_TYPE(${raw}) = 'STRING', JSON_UNQUOTE(${raw}), NULL)`;
  if (col.type === "number") {
    return {
      num: sql`IF(JSON_TYPE(${raw}) IN ('INTEGER','UNSIGNED INTEGER','DOUBLE','DECIMAL'), CAST(JSON_UNQUOTE(${raw}) AS DECIMAL(30,10)), NULL)`,
      str: sql`NULL`,
      trunc: sql`0`,
    };
  }
  if (col.type === "date") {
    return { num: sql`NULL`, str: sql`NULLIF(LEFT(${asString}, 10), '')`, trunc: sql`0` };
  }
  return {
    num: sql`NULL`,
    str: sql`NULLIF(LEFT(LOWER(${asString}), ${STR_LENGTH}), '')`,
    trunc: sql`IF(CHAR_LENGTH(${asString}) > ${STR_LENGTH}, 1, 0)`,
  };
}

/** Inserts/refreshes index rows for one column from the records matching `where`. */
export async function writeIndexRows(
  ex: Executor,
  col: Pick<Column, "id" | "key" | "type">,
  where: SQL,
  mode: "replace" | "ignore",
) {
  const v = valueExpressions(col);
  const verb = mode === "replace" ? sql`REPLACE` : sql`INSERT IGNORE`;
  await ex.execute(sql`${verb} INTO record_index (record_id, column_id, num, str, trunc)
    SELECT ${records.id}, ${col.id}, ${v.num}, ${v.str}, ${v.trunc} FROM ${records} WHERE ${where}`);
}

/** Columns whose index must be kept up to date when rows change (being built, or ready). */
export const maintained = (cols: Column[]) =>
  cols.filter((c) => c.indexStatus === "ready" || c.indexStatus === "building");

/** Called after rows were inserted or edited. `where` selects the affected records. */
export async function refreshIndexRows(ex: Executor, cols: Column[], where: SQL) {
  for (const col of maintained(cols)) await writeIndexRows(ex, col, where, "replace");
}

async function setStatus(columnId: number, status: Column["indexStatus"], error: string | null = null) {
  await db().update(columns).set({ indexStatus: status, indexError: error }).where(eq(columns.id, columnId));
}

async function loadColumn(columnId: number): Promise<Column & { databaseId: number }> {
  const [row] = await db().select().from(columns).where(eq(columns.id, columnId));
  if (!row) throw notFound("Column not found");
  return { ...row, options: row.options ?? [], indexError: row.indexError };
}

async function recordCount(databaseId: number): Promise<number> {
  const [{ n }] = await db()
    .select({ n: sql<number>`COUNT(*)` })
    .from(records)
    .where(eq(records.databaseId, databaseId));
  return Number(n);
}

/** Starts building the index of a column. Empty databases are ready immediately; others build in the background. */
export async function enableIndex(columnId: number): Promise<Column["indexStatus"]> {
  const col = await loadColumn(columnId);
  if (!isIndexable(col.type)) throw badRequest(`${col.type} columns can't be indexed`);
  if (col.type === "select" && col.options.some((o) => o.length > STR_LENGTH)) {
    throw badRequest(`Options longer than ${STR_LENGTH} characters can't be indexed`);
  }
  if (col.indexStatus === "ready" || col.indexStatus === "building") return col.indexStatus;
  const others = await db().select().from(columns).where(eq(columns.databaseId, col.databaseId));
  const used = others.filter((c) => c.id !== columnId && c.indexStatus !== "none").length;
  if (used >= MAX_INDEXED_PER_DATABASE) {
    throw badRequest(`A database can index at most ${MAX_INDEXED_PER_DATABASE} columns. Turn another index off first.`);
  }
  if ((await recordCount(col.databaseId)) === 0) {
    await setStatus(columnId, "ready");
    return "ready";
  }
  await setStatus(columnId, "building");
  await enqueue("index.build", { columnId }, { maxAttempts: 2 });
  return "building";
}

/** Job handler: fills record_index for every existing record of the column, then marks it ready. */
export async function buildColumnIndex(columnId: number) {
  const col = await loadColumn(columnId);
  if (col.indexStatus !== "building") return; // turned off or already done
  try {
    let last = 0;
    for (;;) {
      const [{ hi }] = await db()
        .select({ hi: sql<number | null>`MAX(t.id)` })
        .from(
          db()
            .select({ id: records.id })
            .from(records)
            .where(and(eq(records.databaseId, col.databaseId), gt(records.id, last)))
            .orderBy(asc(records.id))
            .limit(BACKFILL_BATCH)
            .as("t"),
        );
      if (hi === null) break;
      const upper = Number(hi);
      await writeIndexRows(
        db(),
        col,
        sql`${records.databaseId} = ${col.databaseId} AND ${records.id} > ${last} AND ${records.id} <= ${upper}`,
        "ignore",
      );
      last = upper;
    }
    await setStatus(columnId, "ready");
  } catch (e) {
    await setStatus(columnId, "failed", (e as Error).message.slice(0, 500));
    throw e;
  }
}

/** Removes the index rows of a column and marks it unindexed. */
export async function disableIndex(columnId: number) {
  await setStatus(columnId, "none");
  await clearIndexRows(columnId);
}

export async function clearIndexRows(columnId: number) {
  for (;;) {
    const [res] = await db().execute(sql`DELETE FROM record_index WHERE column_id = ${columnId} LIMIT 50000`);
    if (!(res as unknown as { affectedRows: number }).affectedRows) return;
  }
}

/** Indexes the first indexable columns of a new database or column. Best effort: errors are ignored. */
export async function autoIndex(cols: Pick<Column, "id" | "type" | "indexStatus">[]) {
  for (const col of cols) {
    if (col.indexStatus !== "none" || !isIndexable(col.type)) continue;
    try {
      await enableIndex(col.id);
    } catch {
      return; // over the per-database limit or an unindexable option list
    }
  }
}
