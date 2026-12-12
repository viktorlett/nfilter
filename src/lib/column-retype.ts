import "server-only";
// Changing a database column's type after it was created. Every existing value is read again as the new type
// (src/lib/column-type.ts); values that don't fit refuse the change (422, with the first problem rows) unless
// the caller asks to empty them. Saved views lose filter conditions that no longer fit, and the column's lookup
// index is rebuilt for the new type (or turned off for a type that can't be indexed).
import { and, asc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import { columns as columnsT, records, views as viewsT } from "@/db/schema";
import { db } from "./db";
import { badRequest, HttpError, notFound } from "./errors";
import { clearIndexRows, enableIndex, isIndexable, jsonPath } from "./indexing";
import { getColumns } from "./repo";
import { planRetype, retypeViewFilters, suggestSelectOptions, type CellProblem, type RetypeColumn } from "./column-type";
import type { CellValue, ColumnType, IndexStatus } from "./types";
import { uuidSql } from "./uuid-sql";

export interface RetypeInput {
  type: ColumnType;
  /** For select: the options. Left out, they are made from the column's existing values. */
  options?: string[];
  /** What to do with values that don't fit: refuse the change (default) or empty those cells. */
  invalidValues?: "refuse" | "clear";
  /** Only work out what would happen. */
  dryRun?: boolean;
}

export interface RetypeReport {
  from: ColumnType;
  to: ColumnType;
  options: string[];
  /** Rows of the database. */
  rows: number;
  /** Rows whose stored value is rewritten (e.g. "42" becomes 42). */
  changed: number;
  /** Rows whose value doesn't fit the new type, and the first of them. */
  problemCount: number;
  problems: CellProblem[];
  /** Cells emptied because they didn't fit (with invalidValues "clear"). */
  cleared: number;
  /** Saved views that lost filter conditions, and how many conditions went. */
  viewsChanged: number;
  conditionsRemoved: number;
  /** The column's index after the change. */
  indexStatus: IndexStatus;
  dryRun: boolean;
}

export const PROBLEM_SAMPLE = 20;
const READ_BATCH = 5_000;
const WRITE_BATCH = 500;

const dedupe = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** Every row's value of the column, in id order, read in batches. */
async function readValues(databaseId: string, key: string): Promise<{ recordId: string; value: CellValue }[]> {
  const out: { recordId: string; value: CellValue }[] = [];
  for (let last: string | null = null; ; ) {
    const rows = await db()
      // As JSON text, so a string like "42" can't be mistaken for the number 42 by the driver's own JSON parsing.
      .select({ id: records.id, value: sql<string | null>`CAST(JSON_EXTRACT(${records.data}, ${jsonPath(key)}) AS CHAR)` })
      .from(records)
      .where(and(eq(records.databaseId, databaseId), last === null ? undefined : gt(records.id, last)))
      .orderBy(asc(records.id))
      .limit(READ_BATCH);
    for (const r of rows) out.push({ recordId: r.id, value: parseJson(r.value) });
    if (rows.length < READ_BATCH) return out;
    last = rows[rows.length - 1].id;
  }
}

/** A value read as JSON text; SQL NULL (no such key) is an empty cell. */
function parseJson(v: string | null): CellValue {
  return v === null ? null : (JSON.parse(v) as CellValue);
}

export async function retypeColumn(databaseId: string, columnId: string, input: RetypeInput): Promise<RetypeReport> {
  const col = (await getColumns(databaseId)).find((c) => c.id === columnId);
  if (!col) throw notFound("Column not found");
  const dryRun = !!input.dryRun;
  const values = await readValues(databaseId, col.key);

  let options: string[] = [];
  if (input.type === "select") {
    options = dedupe(input.options ?? []);
    if (!options.length) {
      const suggested = suggestSelectOptions(values.map((v) => v.value));
      if (suggested === null) throw badRequest(`"${col.name}" has too many different values to become a select column. Give its options.`);
      if (!suggested.length) throw badRequest("Select columns need at least one option");
      options = suggested;
    }
  }

  const target: RetypeColumn = { type: input.type, required: col.required, options };
  const plan = planRetype(target, values);
  const clear = input.invalidValues === "clear";
  if (clear && plan.problems.length && col.required && input.type !== "boolean") {
    throw badRequest(`"${col.name}" is required, so values that don't fit can't be emptied. Make it optional first.`);
  }

  const views = await db()
    .select({ id: viewsT.id, filter: viewsT.filter, parentFilter: viewsT.parentFilter, parentScope: viewsT.parentScope })
    .from(viewsT)
    .where(eq(viewsT.databaseId, databaseId));
  const viewUpdates = views
    .map((v) => ({ id: v.id, ...retypeViewFilters({ filter: v.filter, parentFilter: v.parentFilter ?? null, parentScope: v.parentScope ?? null }, col.key, input.type) }))
    .filter((v, i) => JSON.stringify([v.filter, v.parentFilter, v.parentScope]) !== JSON.stringify([views[i].filter, views[i].parentFilter ?? null, views[i].parentScope ?? null]));

  const indexed = col.indexStatus !== "none";
  const report: RetypeReport = {
    from: col.type,
    to: input.type,
    options,
    rows: values.length,
    changed: plan.changes.length,
    problemCount: plan.problems.length,
    problems: plan.problems.slice(0, PROBLEM_SAMPLE),
    cleared: clear ? plan.problems.length : 0,
    viewsChanged: viewUpdates.length,
    conditionsRemoved: viewUpdates.reduce((n, v) => n + v.removed, 0),
    indexStatus: indexed && isIndexable(input.type) ? (values.length ? "building" : "ready") : "none",
    dryRun,
  };
  if (input.type === col.type && (input.type !== "select" || options.join("\n") === col.options.join("\n"))) {
    return { ...report, indexStatus: col.indexStatus };
  }
  if (plan.problems.length && !clear) {
    const what = plan.problems.length === 1 ? "1 row has a value" : `${plan.problems.length} rows have values`;
    const err = new HttpError(422, `${what} that can't be ${input.type}: ${plan.problems[0].error}`, report);
    if (!dryRun) throw err;
  }
  if (dryRun) return report;

  const emptied: CellValue = input.type === "boolean" ? false : null;
  const writes = [...plan.changes, ...(clear ? plan.problems.map((p) => ({ recordId: p.recordId, value: emptied })) : [])];
  await db().transaction(async (tx) => {
    // Locks the column so two changes don't interleave; filters stop using the index from here on.
    await tx.select({ id: columnsT.id }).from(columnsT).where(eq(columnsT.id, columnId)).for("update");
    await tx
      .update(columnsT)
      .set({ type: input.type, options, ...(indexed ? { indexStatus: "none" as const, indexError: null } : {}) })
      .where(eq(columnsT.id, columnId));
    for (let i = 0; i < writes.length; i += WRITE_BATCH) {
      const batch = writes.slice(i, i + WRITE_BATCH);
      const cases: SQL[] = batch.map((w) => sql`WHEN ${uuidSql(w.recordId)} THEN CAST(${JSON.stringify(w.value)} AS JSON)`);
      await tx
        .update(records)
        .set({ data: sql`JSON_SET(${records.data}, ${jsonPath(col.key)}, CASE ${records.id} ${sql.join(cases, sql` `)} END)` })
        .where(and(eq(records.databaseId, databaseId), inArray(records.id, batch.map((w) => w.recordId))));
    }
    for (const v of viewUpdates) {
      await tx.update(viewsT).set({ filter: v.filter, parentFilter: v.parentFilter, parentScope: v.parentScope }).where(eq(viewsT.id, v.id));
    }
  });

  // The old index rows hold values of the old type: drop them, then build again if the new type can be indexed.
  if (indexed) {
    await clearIndexRows(columnId);
    if (isIndexable(input.type)) {
      try {
        report.indexStatus = await enableIndex(columnId);
      } catch {
        report.indexStatus = "none"; // e.g. select options too long to index
      }
    }
  }
  return report;
}
