// Reads a responses CSV exported from Google Forms / Sheets or Microsoft Forms (Excel saved as CSV) and works
// out which header identifies the row, which headers are answers, and which view column each answer goes into.
// Pure: no database access, so the plan can be unit-tested and shown before anything is written.
import Papa from "papaparse";
import { matchHeaders, normalizeHeader } from "./header-match";
import { parseValue } from "./values";
import { MAX_VIEW_COLUMNS, type Column, type ColumnType, type FormProvider } from "./types";

/** Headers that describe the submission, not an answer. Normalized (see normalizeHeader). */
const TIME_HEADERS = ["completion time", "timestamp", "dau thoi gian", "submitted at", "submission time", "last modified time"];
const META_HEADERS = new Set(["id", "start time", ...TIME_HEADERS]);
/** Microsoft Forms always exports the respondent's Email and Name; they identify, they are not answers. */
const MICROSOFT_META = new Set(["email", "name"]);
const EMAIL_HEADERS = ["email address", "email", "e mail", "dia chi email", "respondent email", "your email"];

export interface AnswerColumn {
  header: string;
  /** Position in the file. */
  index: number;
  /** Existing view column it fills, or the column that will be created. */
  key: string | null;
  name: string;
  type: ColumnType;
  isNew: boolean;
}

export interface ResponseRow {
  line: number;
  cells: string[];
  identifier: string;
}

export interface ResponsePlan {
  fileOk: boolean;
  issues: string[];
  header: string[];
  identifierHeader: string | null;
  timestampHeader: string | null;
  answers: AnswerColumn[];
  /** Headers that are not imported (meta data, database columns, or new questions when not creating columns). */
  ignored: string[];
  /** Responses, oldest first, so applying them in order makes the latest response win. */
  rows: ResponseRow[];
}

/** How identifiers are compared: trimmed and lowercased (emails are case-insensitive in practice). */
export const normalizeIdentifier = (value: unknown) => String(value ?? "").trim().toLowerCase();

/** The type a new column gets from its answers: number, date or checkbox when every answer clearly is one. */
export function guessColumnType(values: string[]): ColumnType {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (!filled.length) return "text";
  const all = (type: ColumnType) => filled.every((v) => parseValue({ type, required: false, options: [] }, v).ok);
  if (all("number")) return "number";
  if (all("date")) return "date";
  if (filled.every((v) => /^(true|false|yes|no)$/i.test(v))) return "boolean";
  return "text";
}

/** Shortens a question into a column name (columns allow 191 characters). */
const columnName = (header: string) => header.trim().replace(/\s+/g, " ").slice(0, 191);

export function planResponses(
  text: string,
  opts: { identifier: Column; viewColumns: Column[]; databaseColumns: Column[]; createColumns: boolean; provider: FormProvider },
): ResponsePlan {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  const issues = parsed.errors.filter((e) => e.type !== "Delimiter").slice(0, 10).map((e) => `CSV format error: ${e.message}`);
  const [header = [], ...data] = parsed.data;
  const plan: ResponsePlan = { fileOk: false, issues, header, identifierHeader: null, timestampHeader: null, answers: [], ignored: [], rows: [] };
  if (!header.some((h) => h.trim())) {
    issues.push("The file is empty or has no header row");
    return plan;
  }
  const norm = header.map(normalizeHeader);

  // The identifier: the header that matches the identifier column, else a usual "Email" header for email columns.
  const { identifier } = opts;
  let idIndex = matchHeaders(header, [{ ...identifier, required: false }]).byPosition.findIndex((c) => c !== null);
  if (idIndex < 0 && identifier.type === "email") idIndex = norm.findIndex((h) => EMAIL_HEADERS.includes(h));
  if (idIndex < 0) {
    issues.push(`No column in the file identifies the row: add a "${identifier.name}" column`);
    return plan;
  }
  plan.identifierHeader = header[idIndex];
  const timeIndex = TIME_HEADERS.map((t) => norm.indexOf(t)).find((i) => i >= 0) ?? -1;
  plan.timestampHeader = timeIndex >= 0 ? header[timeIndex] : null;

  // Answers: everything else that isn't meta data. Questions that match a database column are not answers
  // (responses never change database values), so they are ignored.
  const candidates = header
    .map((h, index) => ({ h, index }))
    .filter(({ h, index }) => {
      if (index === idIndex || !h.trim()) return false;
      const n = norm[index];
      if (META_HEADERS.has(n) || (opts.provider === "microsoft" && MICROSOFT_META.has(n))) {
        if (index !== timeIndex) plan.ignored.push(h);
        return false;
      }
      return true;
    });
  const toView = matchHeaders(
    candidates.map((c) => c.h),
    opts.viewColumns.map((c) => ({ ...c, required: false })),
  );
  const toDatabase = matchHeaders(
    candidates.map((c) => c.h),
    opts.databaseColumns.map((c) => ({ ...c, required: false })),
  );
  for (const issue of toView.issues) issues.push(`${issue.column}: ${issue.message}`);
  const taken = new Set([...opts.viewColumns, ...opts.databaseColumns].map((c) => c.name.toLowerCase()));
  candidates.forEach(({ h, index }, i) => {
    const col = toView.byPosition[i];
    if (col) return plan.answers.push({ header: h, index, key: col.key, name: col.name, type: col.type, isNew: false });
    if (toDatabase.byPosition[i] || !opts.createColumns || taken.has(columnName(h).toLowerCase())) return plan.ignored.push(h);
    taken.add(columnName(h).toLowerCase());
    const type = guessColumnType(data.map((cells) => cells[index] ?? ""));
    plan.answers.push({ header: h, index, key: null, name: columnName(h), type, isNew: true });
  });
  const added = plan.answers.filter((a) => a.isNew).length;
  if (opts.viewColumns.length + added > MAX_VIEW_COLUMNS) {
    issues.push(`This would add ${added} column(s), but a view can have at most ${MAX_VIEW_COLUMNS} of its own (it has ${opts.viewColumns.length})`);
  }

  // Responses oldest first. Rows whose time can't be read keep their place in the file.
  const rows = data.map((cells, i) => ({
    line: i + 2,
    cells,
    identifier: cells[idIndex] ?? "",
    time: timeIndex >= 0 ? Date.parse(cells[timeIndex] ?? "") : NaN,
    order: i,
  }));
  if (timeIndex >= 0 && rows.every((r) => !Number.isNaN(r.time))) rows.sort((a, b) => a.time - b.time || a.order - b.order);
  plan.rows = rows.map(({ line, cells, identifier }) => ({ line, cells, identifier }));
  plan.fileOk = issues.length === 0;
  return plan;
}
