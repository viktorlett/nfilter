// The rows an import skipped, as a CSV the user can fix and import again. Pure; runs in the browser.
import Papa from "papaparse";

/** How many skipped rows the import response carries in full (values and reasons). */
export const SKIPPED_ROWS_LIMIT = 1000;

export interface SkippedRow {
  line: number;
  cells: string[];
  errors: { column?: string; message: string }[];
}

/** Why a row was skipped, in one line: `Email "x" is not a valid email; Plan "Gold" is not one of: Free, Pro`. */
export function skippedReason(row: SkippedRow): string {
  return row.errors.map((e) => e.message).join("; ");
}

/**
 * The skipped rows with the file's own header and values, plus an "error" column saying what to fix.
 * Short or long rows are padded or cut to the header's width so the columns stay aligned.
 * Starts with a BOM so Excel reads accents correctly.
 */
export function skippedRowsCsv(header: string[], rows: SkippedRow[]): string {
  const width = header.length;
  const data = rows.map((r) => [...Array.from({ length: width }, (_, i) => r.cells[i] ?? ""), skippedReason(r)]);
  return "﻿" + Papa.unparse({ fields: [...header, "error"], data }, { newline: "\r\n" });
}
