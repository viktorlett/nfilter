// Planning "merge a view column into the database": which database column it lands in, and what happens to
// each value. Pure, so the preview and the merge use the same rules.
import { normalizeHeader } from "./header-match";
import type { CellValue, Column, FilterGroup, FilterNode, SortRule } from "./types";
import { parseValue } from "./values";

/** The database column a view column merges into: same key, else the same name (case, accents, spaces ignored). */
export function matchColumn(viewCol: Pick<Column, "key" | "name">, dbCols: Column[]): Column | null {
  return dbCols.find((c) => c.key === viewCol.key) ?? dbCols.find((c) => normalizeHeader(c.name) === normalizeHeader(viewCol.name)) ?? null;
}

/** Options a select column needs so every option of the view column fits. */
export function missingOptions(target: Pick<Column, "type" | "options">, source: Pick<Column, "type" | "options">): string[] {
  if (target.type !== "select" || source.type !== "select") return [];
  const have = new Set(target.options.map((o) => o.toLowerCase()));
  return source.options.filter((o) => !have.has(o.toLowerCase()));
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === "";

export interface MergeRow {
  recordId: string;
  /** The view's value. */
  value: CellValue;
  /** The row's current value in the database column (undefined when the column is new). */
  current?: unknown;
}

export interface MergeSkip {
  recordId: string;
  value: CellValue;
  error: string;
}

export interface MergePlan {
  /** Values to write, already in the database column's format. */
  writes: { recordId: string; value: CellValue }[];
  /** Rows whose database value was empty and gets the view's value. */
  filled: number;
  /** Rows whose database value was different and is replaced. */
  overwritten: number;
  /** Rows that already hold the same value. */
  unchanged: number;
  /** View values that don't fit the database column's type; they are left out. */
  skipped: MergeSkip[];
}

/**
 * What merging does for each row with a view value: it is checked against the database column (with any added
 * select options) and written, replacing what was there. Empty view values are never written, so they never
 * erase database data.
 */
export function planMerge(target: Pick<Column, "type" | "options" | "required">, rows: MergeRow[]): MergePlan {
  const plan: MergePlan = { writes: [], filled: 0, overwritten: 0, unchanged: 0, skipped: [] };
  const col = { ...target, required: false };
  for (const row of rows) {
    if (isEmpty(row.value)) continue;
    const r = parseValue(col, row.value);
    if (!r.ok) {
      plan.skipped.push({ recordId: row.recordId, value: row.value, error: r.error });
      continue;
    }
    if (isEmpty(r.value)) continue;
    if (isEmpty(row.current)) plan.filled++;
    else if (JSON.stringify(row.current) === JSON.stringify(r.value)) {
      plan.unchanged++;
      continue;
    } else plan.overwritten++;
    plan.writes.push({ recordId: row.recordId, value: r.value });
  }
  return plan;
}

/** The filter and sorts with every reference to column `from` pointed at `to` instead. */
export function renameColumnRefs(filter: FilterGroup, sorts: SortRule[], from: string, to: string): { filter: FilterGroup; sorts: SortRule[] } {
  const walk = (n: FilterNode): FilterNode =>
    n.type === "group" ? { ...n, children: n.children.map(walk) } : n.columnKey === from ? { ...n, columnKey: to } : n;
  return { filter: walk(filter) as FilterGroup, sorts: sorts.map((s) => (s.columnKey === from ? { ...s, columnKey: to } : s)) };
}
