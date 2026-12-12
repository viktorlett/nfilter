// Changing a database column's type after it was created, and making columns from a CSV header.
// Pure (no server-only imports): the server uses it in src/lib/column-retype.ts, the browser may too.
import { operatorSpec, type CellValue, type Column, type ColumnType, type FilterGroup, type FilterNode, type RowScope } from "./types";
import { parseValue, type ParseResult } from "./values";

export type RetypeColumn = Pick<Column, "type" | "required" | "options">;

/** A stored value read again as the new type, the same way an import or a form would read it. */
export function convertCell(col: RetypeColumn, stored: CellValue | undefined): ParseResult {
  if (stored === undefined || stored === null) return parseValue(col, null);
  if (typeof stored === "boolean" && col.type !== "boolean") return parseValue(col, String(stored));
  return parseValue(col, stored);
}

export interface CellProblem {
  recordId: string;
  value: CellValue;
  error: string;
}

export interface RetypePlan {
  /** Rows whose stored value changes (only those), with the new value. */
  changes: { recordId: string; value: CellValue }[];
  /** Rows whose value doesn't fit the new type. */
  problems: CellProblem[];
}

/** Works out what every existing value becomes under the new type. */
export function planRetype(col: RetypeColumn, rows: { recordId: string; value: CellValue | undefined }[]): RetypePlan {
  const plan: RetypePlan = { changes: [], problems: [] };
  for (const { recordId, value } of rows) {
    const r = convertCell(col, value);
    if (!r.ok) plan.problems.push({ recordId, value: value ?? null, error: r.error });
    else if (r.value !== (value ?? null)) plan.changes.push({ recordId, value: r.value });
  }
  return plan;
}

/** Most options made from existing values when a column becomes a select without options. */
export const MAX_SUGGESTED_OPTIONS = 100;

/**
 * The distinct non-empty values, in first-seen order and ignoring letter case, as select options.
 * null when there are more than `max`: such a column is better left as text.
 */
export function suggestSelectOptions(values: (CellValue | undefined)[], max = MAX_SUGGESTED_OPTIONS): string[] | null {
  const seen = new Map<string, string>();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.set(s.toLowerCase(), s);
    if (seen.size > max) return null;
  }
  return [...seen.values()];
}

/** True when a saved condition still works on a column of this type (operator and value). */
export function conditionFits(type: ColumnType, node: Extract<FilterNode, { type: "condition" }>): boolean {
  if (!operatorSpec(type, node.operator)) return false;
  const v = Array.isArray(node.value) ? node.value[0] : node.value;
  if (v === undefined || String(v).trim() === "") return true; // an unfinished condition is ignored anyway
  if (type === "number") return Number.isFinite(Number(String(v).trim()));
  if (type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(String(v).trim());
  return true;
}

/** Drops conditions on `key` that don't fit the new type; says how many were dropped. */
export function dropUnfitConditions(filter: FilterGroup, key: string, type: ColumnType): { filter: FilterGroup; removed: number } {
  let removed = 0;
  const walk = (g: FilterGroup): FilterGroup => ({
    ...g,
    children: g.children.flatMap((c): FilterNode[] => {
      if (c.type === "group") return [walk(c)];
      if (c.columnKey !== key || conditionFits(type, c)) return [c];
      removed++;
      return [];
    }),
  });
  return { filter: walk(filter), removed };
}

type ViewFilters = { filter: FilterGroup; parentFilter: FilterGroup | null; parentScope: RowScope | null };

/** The same for everything a view keeps a filter in: its filter, its locked parent filter and its parent's rows. */
export function retypeViewFilters(view: ViewFilters, key: string, type: ColumnType): ViewFilters & { removed: number } {
  const own = dropUnfitConditions(view.filter, key, type);
  // The locked half is a copy of what is inside `filter`, so it isn't counted twice.
  const parentFilter = view.parentFilter ? dropUnfitConditions(view.parentFilter, key, type).filter : null;
  const scope = (s: RowScope | null | undefined): RowScope | null =>
    s ? { ...s, filter: dropUnfitConditions(s.filter, key, type).filter, scope: scope(s.scope) } : null;
  return { filter: own.filter, parentFilter, parentScope: scope(view.parentScope), removed: own.removed };
}

export const MAX_COLUMN_NAME = 191;
export const MAX_COLUMNS = 100;

/**
 * Column names for a CSV header, one per position: trimmed, "Column N" for a blank header, and made unique
 * (ignoring letter case, also against `taken`) by adding " 2", " 3", … Every column is text.
 */
export function columnNamesFromHeader(header: string[], taken: string[] = []): string[] {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  return header.map((h, i) => {
    const base = (h.replace(/^﻿/, "").trim() || `Column ${i + 1}`).slice(0, MAX_COLUMN_NAME - 4);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}
