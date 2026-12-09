// Pure helpers for view columns (columns that exist only in one saved view). Used by the server and the browser.
import type { Column, DataRecord, FilterGroup, SortRule, View } from "./types";

/** Removes filter conditions and sorts that read any of the given column keys. Empty groups are kept. */
export function stripColumnRefs(filter: FilterGroup, sorts: SortRule[], keys: Iterable<string>): { filter: FilterGroup; sorts: SortRule[] } {
  const drop = new Set(keys);
  const strip = (g: FilterGroup): FilterGroup => ({
    ...g,
    children: g.children
      .filter((c) => c.type === "group" || !drop.has(c.columnKey))
      .map((c) => (c.type === "group" ? strip(c) : c)),
  });
  return { filter: strip(filter), sorts: sorts.filter((s) => !drop.has(s.columnKey)) };
}

/** The columns shown while a view is open: the database's columns, then the view's own. */
export function columnsForView(databaseColumns: Column[], view: Pick<View, "columns"> | null | undefined): Column[] {
  return view ? [...databaseColumns, ...view.columns] : databaseColumns;
}

/** One record with its view values folded into `data` (keys never collide with database column keys). */
export function mergeViewData(record: DataRecord): DataRecord {
  if (!record.viewData) return record;
  const { viewData, ...rest } = record;
  return { ...rest, data: { ...record.data, ...viewData } };
}
