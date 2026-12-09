// Builds the import page's preview from a dry-run response. Pure, so it is unit tested.
import type { ColumnMatch } from "./header-match";
import type { RecordData } from "./types";
import { formatValue } from "./values";

/** Rows the dry run returns for the preview. */
export const PREVIEW_ROWS = 10;

export interface ImportPreview {
  /** Columns found in the file, in the database's order, with the CSV header each one was read from. */
  columns: { key: string; name: string; header: string; renamed: boolean }[];
  /** Database columns the file doesn't have (they will be empty). */
  missing: string[];
  /** Cell text per row, in the order of `columns`. */
  rows: string[][];
}

/** Only the columns matched in the file are shown; values are the parsed ones that would be stored. */
export function buildImportPreview(matches: ColumnMatch[], rows: RecordData[]): ImportPreview {
  const found = matches.filter((m): m is ColumnMatch & { header: string } => m.header !== null);
  return {
    columns: found.map((m) => ({ key: m.key, name: m.name, header: m.header, renamed: m.header.trim() !== m.name })),
    missing: matches.filter((m) => m.header === null).map((m) => m.name),
    rows: rows.map((r) => found.map((m) => formatValue(r[m.key]))),
  };
}
