import "server-only";
import Papa from "papaparse";
import type { Column, DataRecord, RecordData } from "./types";
import { formatValue, parseValue } from "./values";

export interface ImportIssue {
  row?: number; // 1-based line number in the file (header is line 1)
  column?: string;
  message: string;
}

export interface ImportResult {
  ok: boolean;
  rows: RecordData[];
  issues: ImportIssue[];
  totalRows: number;
}

const MAX_ISSUES = 200;
const norm = (s: string) => s.trim().toLowerCase();

/**
 * Parses a CSV and validates it strictly against the database definition:
 * - every header must match a column (by name or key, case-insensitive)
 * - every required column must be present
 * - every cell must parse as its column's type
 * Nothing is imported unless the whole file is valid.
 */
export function parseCsvForDatabase(text: string, columns: Column[]): ImportResult {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  const issues: ImportIssue[] = [];
  // A file with a single column has no delimiter to detect; that is not a problem.
  const formatErrors = parsed.errors.filter((e) => e.type !== "Delimiter");
  for (const e of formatErrors.slice(0, 20)) {
    issues.push({ row: e.row !== undefined ? e.row + 1 : undefined, message: `CSV format error: ${e.message}` });
  }
  const [header, ...body] = parsed.data;
  if (!header || header.every((h) => !h.trim())) {
    return { ok: false, rows: [], issues: [{ message: "The file is empty or has no header row" }], totalRows: 0 };
  }

  const byName = new Map<string, Column>();
  for (const c of columns) {
    byName.set(norm(c.name), c);
    byName.set(norm(c.key), c);
  }
  const mapping: (Column | null)[] = [];
  const seen = new Set<string>();
  header.forEach((h, i) => {
    const col = byName.get(norm(h));
    if (!col) {
      issues.push({ row: 1, column: h, message: `Header "${h}" (column ${i + 1}) is not defined in this database` });
      mapping.push(null);
    } else if (seen.has(col.key)) {
      issues.push({ row: 1, column: h, message: `Column "${col.name}" appears more than once` });
      mapping.push(null);
    } else {
      seen.add(col.key);
      mapping.push(col);
    }
  });
  for (const c of columns) {
    if (c.required && !seen.has(c.key)) issues.push({ row: 1, column: c.name, message: `Required column "${c.name}" is missing` });
  }
  if (issues.length) return { ok: false, rows: [], issues, totalRows: body.length };

  const rows: RecordData[] = [];
  body.forEach((cells, idx) => {
    const line = idx + 2;
    if (cells.length !== header.length) {
      if (issues.length < MAX_ISSUES)
        issues.push({ row: line, message: `Expected ${header.length} values but found ${cells.length}` });
      return;
    }
    const data: RecordData = {};
    mapping.forEach((col, i) => {
      if (!col) return;
      const r = parseValue(col, cells[i]);
      if (r.ok) data[col.key] = r.value;
      else if (issues.length < MAX_ISSUES) issues.push({ row: line, column: col.name, message: `${col.name} ${r.error}` });
    });
    // Columns not present in the file get their empty value.
    for (const c of columns) if (!(c.key in data) && !seen.has(c.key)) data[c.key] = c.type === "boolean" ? false : null;
    rows.push(data);
  });
  if (issues.length >= MAX_ISSUES) issues.push({ message: `Stopped after ${MAX_ISSUES} problems` });
  return { ok: issues.length === 0, rows: issues.length ? [] : rows, issues, totalRows: body.length };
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
