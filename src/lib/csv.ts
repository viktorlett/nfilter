import "server-only";
import Papa from "papaparse";
import { matchHeaders, type ColumnMatch } from "./header-match";
import type { Column, DataRecord, RecordData } from "./types";
import { formatValue, parseValue } from "./values";

export interface ImportIssue {
  row?: number; // 1-based line number in the file (header is line 1)
  column?: string;
  message: string;
}

export interface ImportResult {
  /** True when every row is valid and nothing blocks the file: a strict import may go ahead. */
  ok: boolean;
  /** The parsed rows, only when ok (strict import). */
  rows: RecordData[];
  /** File problems first, then row problems (capped at 200), for display. */
  issues: ImportIssue[];
  /** Data rows in the file, blank lines not counted. */
  totalRows: number;
  /** Which header each database column was read from (empty when the file has no header row). */
  columns: ColumnMatch[];
  /** Headers that match no column; their values are left out. */
  ignored: string[];
  /** False when the file itself is unusable (unreadable, no header, missing or ambiguous columns): nothing can be imported. */
  fileOk: boolean;
  /** The header row as written in the file. */
  header: string[];
  /** Rows that passed every check, in file order (also when other rows failed). */
  validRows: RecordData[];
  /** Rows that failed, with their original values and every reason. */
  invalidRows: InvalidRow[];
}

/** A data row that can't be imported: its line in the file, the cells as written and why. */
export interface InvalidRow {
  line: number;
  cells: string[];
  errors: { column?: string; message: string }[];
}

const MAX_ISSUES = 200;
const isBlank = (cells: string[]) => cells.every((c) => !c.trim());

/**
 * Parses a CSV and checks it against the database definition:
 * - headers are matched to columns in any order, ignoring case, accents and separators (see matchHeaders);
 *   headers that match no column are ignored, ambiguous or repeated ones are problems
 * - every required column must be present
 * - every cell must parse as its column's type
 * Problems with the file block everything. Problems with a row only affect that row: `ok` is false (a strict
 * import refuses the file) but `validRows` still holds the good rows for an import that skips the bad ones.
 * Blank lines are ignored; line numbers count every record of the file, header included.
 */
export function parseCsvForDatabase(text: string, columns: Column[], opts: { positional?: boolean } = {}): ImportResult {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: false });
  const fileIssues: ImportIssue[] = [];
  // A file with a single column has no delimiter to detect; that is not a problem. Anything else (an unclosed
  // quote, say) means the rows can't be trusted, so it blocks the whole file.
  for (const e of parsed.errors.filter((e) => e.type !== "Delimiter").slice(0, 20)) {
    fileIssues.push({ row: e.row !== undefined ? e.row + 1 : undefined, message: `CSV format error: ${e.message}` });
  }
  const headerIndex = parsed.data.findIndex((cells) => !isBlank(cells));
  const empty = { rows: [], totalRows: 0, columns: [], ignored: [], header: [], validRows: [], invalidRows: [] };
  if (headerIndex < 0) {
    return { ok: false, fileOk: false, issues: [{ message: "The file is empty or has no header row" }], ...empty };
  }
  const header = parsed.data[headerIndex];
  const body = parsed.data
    .map((cells, i) => ({ cells, line: i + 1 }))
    .slice(headerIndex + 1)
    .filter((r) => !isBlank(r.cells));

  // positional: the columns were made from this header, one per position (a database's first import).
  const match = opts.positional
    ? { byPosition: header.map((_, i) => columns[i] ?? null), columns: columns.map((c, i) => ({ key: c.key, name: c.name, header: header[i] ?? null })), ignored: [], issues: [] }
    : matchHeaders(header, columns);
  const mapping = match.byPosition;
  const seen = new Set(mapping.filter((c) => c).map((c) => c!.key));
  for (const issue of match.issues) fileIssues.push({ row: headerIndex + 1, ...issue });
  const report = { columns: match.columns, ignored: match.ignored, header, totalRows: body.length };
  if (fileIssues.length) {
    return { ok: false, fileOk: false, rows: [], issues: fileIssues, validRows: [], invalidRows: [], ...report };
  }

  const validRows: RecordData[] = [];
  const invalidRows: InvalidRow[] = [];
  for (const { cells, line } of body) {
    if (cells.length !== header.length) {
      invalidRows.push({ line, cells, errors: [{ message: `Expected ${header.length} values but found ${cells.length}` }] });
      continue;
    }
    const data: RecordData = {};
    const errors: InvalidRow["errors"] = [];
    mapping.forEach((col, i) => {
      if (!col) return;
      const r = parseValue(col, cells[i]);
      if (r.ok) data[col.key] = r.value;
      else errors.push({ column: col.name, message: `${col.name} ${r.error}` });
    });
    if (errors.length) {
      invalidRows.push({ line, cells, errors });
      continue;
    }
    // Columns not present in the file get their empty value.
    for (const c of columns) if (!(c.key in data) && !seen.has(c.key)) data[c.key] = c.type === "boolean" ? false : null;
    validRows.push(data);
  }

  const issues: ImportIssue[] = [];
  for (const r of invalidRows) {
    for (const e of r.errors) {
      if (issues.length < MAX_ISSUES) issues.push({ row: r.line, ...e });
    }
  }
  if (issues.length >= MAX_ISSUES) issues.push({ message: `Stopped after ${MAX_ISSUES} problems` });
  const ok = invalidRows.length === 0;
  return { ok, fileOk: true, rows: ok ? validRows : [], issues, validRows, invalidRows, ...report };
}

/** The file's header row (its first non-blank line), or [] for an empty or unreadable file. */
export function readCsvHeader(text: string): string[] {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: false });
  return parsed.data.find((cells) => !isBlank(cells)) ?? [];
}

export function templateCsv(columns: Column[]): string {
  const example = columns.map((c) => {
    switch (c.type) {
      case "number":
        return "42";
      case "email":
        return "jane@example.com";
      case "phone":
        return "+14155550123";
      case "date":
        return "2026-01-31";
      case "boolean":
        return "true";
      case "select":
        return c.options[0] ?? "";
      default:
        return `Example ${c.name}`;
    }
  });
  return Papa.unparse({ fields: columns.map((c) => c.name), data: [example] });
}

export function recordsToCsvChunk(columns: Column[], records: DataRecord[], withHeader: boolean): string {
  const csv = Papa.unparse(
    {
      fields: columns.map((c) => c.name),
      data: records.map((r) => columns.map((c) => formatValue(r.data[c.key]))),
    },
    { header: withHeader },
  );
  return csv + "\r\n";
}
