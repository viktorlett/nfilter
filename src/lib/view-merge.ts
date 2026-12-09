import "server-only";
// Merging a view's own column back into the database: the column becomes a database column (or lands in the
// database column of the same name) and the view's values are written into the rows' data.
import { and, eq, inArray, sql } from "drizzle-orm";
import { columns as columnsT, databases, records, viewColumns, views } from "@/db/schema";
import { db, type Tx } from "./db";
import { HttpError, notFound } from "./errors";
import { autoIndex, jsonPath, refreshIndexRows } from "./indexing";
import { matchColumn, missingOptions, planMerge, renameColumnRefs, type MergeRow, type MergeSkip } from "./merge-plan";
import { getColumns, getView } from "./repo";
import { slugifyKey } from "./values";
import type { CellValue, Column, View } from "./types";

const BATCH = 500;

export interface MergePreview {
  /** "new": a database column is added; "conflict": the database already has a column with this key or name. */
  case: "new" | "conflict";
  column: { id: number; name: string; type: Column["type"] };
  target: { id: number; key: string; name: string; type: Column["type"] } | null;
  /** View values (non-empty cells). */
  values: number;
  filled: number;
  overwritten: number;
  unchanged: number;
  skipped: number;
  skippedSample: MergeSkip[];
  /** Select options the database column gets added. */
  missingOptions: string[];
  typeDiffers: boolean;
}

export interface MergeResult extends MergePreview {
  /** The database column the values are now in. */
  databaseColumn: Column;
  written: number;
  removedFromView: boolean;
}

type Ex = Pick<Tx, "execute">;

async function loadRows(ex: Ex, columnId: number, targetKey: string | null): Promise<MergeRow[]> {
  // As JSON text, parsed here, so a value never changes type on the way (e.g. the text "123").
  const current = targetKey ? sql`CAST(JSON_EXTRACT(r.data, ${jsonPath(targetKey)}) AS CHAR)` : sql`NULL`;
  const [rows] = (await ex.execute(sql`SELECT v.record_id AS recordId, CAST(v.value AS CHAR) AS value, ${current} AS current
    FROM nf_view_cell_values v JOIN records r ON r.id = v.record_id
    WHERE v.column_id = ${columnId} ORDER BY v.record_id`)) as unknown as [{ recordId: number; value: string | null; current: string | null }[]];
  const parse = (v: string | null) => (v === null ? null : JSON.parse(v));
  return rows.map((r) => ({ recordId: Number(r.recordId), value: parse(r.value) as CellValue, current: parse(r.current) }));
}

async function plan(ex: Ex, view: View, columnId: number) {
  const vcol = view.columns.find((c) => c.id === columnId);
  if (!vcol) throw notFound("Column not found");
  const dbCols = await getColumns(view.databaseId);
  const target = matchColumn(vcol, dbCols);
  const missing = target ? missingOptions(target, vcol) : [];
  const shape = target ? { ...target, options: [...target.options, ...missing] } : vcol;
  const rows = await loadRows(ex, columnId, target?.key ?? null);
  const p = planMerge(shape, rows);
  const preview: MergePreview = {
    case: target ? "conflict" : "new",
    column: { id: vcol.id, name: vcol.name, type: vcol.type },
    target: target ? { id: target.id, key: target.key, name: target.name, type: target.type } : null,
    values: rows.filter((r) => r.value !== null && r.value !== "").length,
    filled: p.filled,
    overwritten: p.overwritten,
    unchanged: p.unchanged,
    skipped: p.skipped.length,
    skippedSample: p.skipped.slice(0, 20),
    missingOptions: missing,
    typeDiffers: !!target && target.type !== vcol.type,
  };
  return { vcol, dbCols, target, missing, writes: p.writes, preview };
}

/** What merging the view column would do, without changing anything. */
export async function previewMerge(viewId: number, columnId: number): Promise<MergePreview> {
  return (await plan(db(), await getView(viewId), columnId)).preview;
}

/**
 * Merges the view column into the database in one transaction. A new database column is added unless one with
 * the same key or name exists; then `force` is required and the view's values replace the rows' values in it
 * (empty view cells never erase anything; values that don't fit its type are skipped). The column definition is
 * kept, except that missing select options are added. With `removeFromView` the view column goes afterwards and
 * the view's filter and sorts point at the database column instead.
 */
export async function mergeViewColumn(viewId: number, columnId: number, opts: { force?: boolean; removeFromView?: boolean } = {}): Promise<MergeResult> {
  const view = await getView(viewId);
  const result = await db().transaction(async (tx) => {
    // One merge of a column at a time: a second one waits here, then finds the values already in place.
    const [locked] = await tx.select({ id: viewColumns.id }).from(viewColumns).where(eq(viewColumns.id, columnId)).for("update");
    if (!locked) throw notFound("Column not found");
    const { vcol, dbCols, target, missing, writes, preview } = await plan(tx, view, columnId);
    if (target && !opts.force) {
      throw new HttpError(409, `The database already has a column "${target.name}". Merge with force to write this view's values into it.`, preview);
    }

    let dbCol: Column;
    if (target) {
      if (missing.length) await tx.update(columnsT).set({ options: [...target.options, ...missing] }).where(eq(columnsT.id, target.id));
      dbCol = { ...target, options: [...target.options, ...missing] };
    } else {
      // Unique against every view column key of the database, so a key still means one column in any view.
      const viewKeys = await tx
        .select({ id: viewColumns.id, key: viewColumns.key })
        .from(viewColumns)
        .innerJoin(views, eq(views.id, viewColumns.viewId))
        .where(eq(views.databaseId, view.databaseId));
      const taken = new Set([...dbCols.map((c) => c.key), ...viewKeys.filter((k) => !(opts.removeFromView && k.id === vcol.id)).map((k) => k.key)]);
      const base = slugifyKey(vcol.name);
      let key = base;
      for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
      const position = dbCols.reduce((m, c) => Math.max(m, c.position), -1) + 1;
      await tx.insert(columnsT).values({ databaseId: view.databaseId, name: vcol.name, key, type: vcol.type, required: false, options: vcol.options, position });
      const [row] = await tx.select().from(columnsT).where(and(eq(columnsT.databaseId, view.databaseId), eq(columnsT.key, key)));
      dbCol = { ...row, options: row.options ?? [] } as Column;
    }

    for (let i = 0; i < writes.length; i += BATCH) {
      const batch = writes.slice(i, i + BATCH);
      const ids = batch.map((w) => w.recordId);
      const cases = sql.join(
        batch.map((w) => sql`WHEN ${w.recordId} THEN CAST(${JSON.stringify(w.value)} AS JSON)`),
        sql` `,
      );
      await tx
        .update(records)
        .set({ data: sql`JSON_SET(${records.data}, ${jsonPath(dbCol.key)}, CASE ${records.id} ${cases} END)` })
        .where(and(eq(records.databaseId, view.databaseId), inArray(records.id, ids)));
      await refreshIndexRows(tx, [dbCol], sql`${records.databaseId} = ${view.databaseId} AND ${inArray(records.id, ids)}`);
    }

    if (opts.removeFromView) {
      await tx.delete(viewColumns).where(eq(viewColumns.id, vcol.id));
      if (vcol.key !== dbCol.key) await tx.update(views).set(renameColumnRefs(view.filter, view.sorts, vcol.key, dbCol.key)).where(eq(views.id, view.id));
    }
    await tx.update(databases).set({ updatedAt: sql`CURRENT_TIMESTAMP` }).where(eq(databases.id, view.databaseId));
    return { ...preview, databaseColumn: dbCol, written: writes.length, removedFromView: !!opts.removeFromView };
  });
  if (result.case === "new") {
    await autoIndex([result.databaseColumn]);
    result.databaseColumn = (await getColumns(view.databaseId)).find((c) => c.id === result.databaseColumn.id)!;
  }
  return result;
}
