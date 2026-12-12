import "server-only";
// Forms linked to a view (Google Forms, Microsoft Forms, any https form) and their responses.
// Responses only ever write the view's own columns (nf_view_cell_values), never database values.
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { viewForms } from "@/db/schema";
import { db } from "./db";
import { badRequest, notFound } from "./errors";
import { checkFormUrl } from "./forms";
import { normalizeIdentifier, planResponses, type AnswerColumn, type ResponsePlan } from "./form-responses";
import { matchHeaders } from "./header-match";
import { addViewColumn, getColumns, getView, iterateRecords, queryRecords, setViewCells, toViewForm } from "./repo";
import { SKIPPED_ROWS_LIMIT, type SkippedRow } from "./skipped-rows";
import { MAX_VIEW_FORMS, type CellValue, type Column, type FormProvider, type View, type ViewForm } from "./types";
import { parseValue, slugifyKey } from "./values";

export interface FormInput {
  name: string;
  provider: FormProvider;
  formUrl: string;
  identifierKey: string;
  prefill: Record<string, string>;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");

/** All columns a form can use while the view is open: the database's, then the view's own. */
async function viewAndColumns(viewId: string): Promise<{ view: View; databaseColumns: Column[]; all: Column[] }> {
  const view = await getView(viewId);
  const databaseColumns = await getColumns(view.databaseId);
  return { view, databaseColumns, all: [...databaseColumns, ...view.columns] };
}

function checkFormInput(input: FormInput, columns: Column[]): FormInput {
  const url = checkFormUrl(input.provider, input.formUrl);
  if (!url.ok) throw badRequest(url.error);
  const keys = new Set(columns.map((c) => c.key));
  if (!keys.has(input.identifierKey)) throw badRequest(`Unknown identifier column "${input.identifierKey}"`);
  for (const [entryId, key] of Object.entries(input.prefill)) {
    if (!/^\d{1,20}$/.test(entryId)) throw badRequest(`"${entryId}" is not a Google Forms entry id (digits only)`);
    if (!keys.has(key)) throw badRequest(`Unknown column "${key}" in pre-fill`);
  }
  if (input.provider !== "google" && Object.keys(input.prefill).length) throw badRequest("Only Google Forms links can be pre-filled");
  return { ...input, formUrl: url.url };
}

export async function getForm(viewId: string, formId: string): Promise<ViewForm & { databaseId: string }> {
  const [row] = await db().select().from(viewForms).where(and(eq(viewForms.id, formId), eq(viewForms.viewId, viewId)));
  if (!row) throw notFound("Form not found");
  return { ...toViewForm(row), databaseId: (await getView(viewId)).databaseId };
}

/** Creates a form. The webhook token is returned only here (and on rotation); only its hash is stored. */
export async function createForm(viewId: string, input: FormInput): Promise<ViewForm & { token: string }> {
  const { view, all } = await viewAndColumns(viewId);
  if (view.forms.length >= MAX_VIEW_FORMS) throw badRequest(
      MAX_VIEW_FORMS === 1 ? "This view already has a form. Edit or delete it to link another one." : `A view can have at most ${MAX_VIEW_FORMS} forms`,
    );
  if (view.forms.some((f) => f.name.toLowerCase() === input.name.toLowerCase())) throw badRequest(`A form named "${input.name}" already exists`);
  const checked = checkFormInput(input, all);
  const taken = new Set(view.forms.map((f) => f.key));
  const base = slugifyKey(input.name);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  const token = newToken();
  const [{ id }] = await db()
    .insert(viewForms)
    .values({ viewId, ...checked, key, tokenHash: hashToken(token) })
    .$returningId();
  return { ...(await getForm(viewId, id)), token };
}

export async function updateForm(viewId: string, formId: string, input: Partial<FormInput>): Promise<ViewForm> {
  const form = await getForm(viewId, formId);
  const { view, all } = await viewAndColumns(viewId);
  if (input.name && view.forms.some((f) => f.id !== formId && f.name.toLowerCase() === input.name!.toLowerCase())) {
    throw badRequest(`A form named "${input.name}" already exists`);
  }
  const merged = checkFormInput({ ...form, ...input }, all);
  await db()
    .update(viewForms)
    .set({ name: merged.name, provider: merged.provider, formUrl: merged.formUrl, identifierKey: merged.identifierKey, prefill: merged.prefill })
    .where(eq(viewForms.id, formId));
  return getForm(viewId, formId);
}

export async function deleteForm(viewId: string, formId: string) {
  await getForm(viewId, formId);
  await db().delete(viewForms).where(eq(viewForms.id, formId));
}

/** Replaces the webhook token: the old one stops working at once. */
export async function rotateFormToken(viewId: string, formId: string): Promise<string> {
  await getForm(viewId, formId);
  const token = newToken();
  await db().update(viewForms).set({ tokenHash: hashToken(token) }).where(eq(viewForms.id, formId));
  return token;
}

// ---------- responses ----------

export interface ResponsesReport {
  fileOk: boolean;
  issues: string[];
  totalRows: number;
  matchedCount: number;
  skippedCount: number;
  skipped: SkippedRow[];
  header: string[];
  identifierHeader: string | null;
  timestampHeader: string | null;
  answers: Omit<AnswerColumn, "index">[];
  ignored: string[];
  /** Values written (cells), 0 on a dry run. */
  updated: number;
  /** First rows that will be written: identifier and answers by column name. */
  preview: { identifier: string; values: Record<string, string> }[];
}

const PREVIEW_ROWS = 10;

/** Every row of the view (its filter and row limit applied), by normalized identifier. */
async function rowsByIdentifier(view: View, identifierKey: string): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for await (const batch of iterateRecords(view.databaseId, view.filter, view.sorts, { viewId: view.id, batchSize: 2000, limit: view.rowLimit })) {
    for (const r of batch) {
      const id = normalizeIdentifier(r.data[identifierKey]);
      if (!id) continue;
      const list = map.get(id);
      if (list) list.push(r.id);
      else map.set(id, [r.id]);
    }
  }
  return map;
}

/**
 * Imports a responses CSV into the view's own columns. Rows are matched to the view's rows by the form's
 * identifier column; unmatched or invalid responses are skipped and reported. With createColumns, questions
 * that match no view column become new view columns (type guessed from the answers). The latest response wins.
 */
export async function importResponses(
  viewId: string,
  formId: string,
  text: string,
  opts: { dryRun: boolean; createColumns: boolean },
): Promise<ResponsesReport> {
  const form = await getForm(viewId, formId);
  const { view, databaseColumns, all } = await viewAndColumns(viewId);
  const identifier = all.find((c) => c.key === form.identifierKey);
  if (!identifier) throw badRequest(`The form's identifier column "${form.identifierKey}" no longer exists`);
  const plan = planResponses(text, { identifier, viewColumns: view.columns, databaseColumns, createColumns: opts.createColumns, provider: form.provider });
  const report: ResponsesReport = {
    fileOk: plan.fileOk,
    issues: plan.issues,
    totalRows: plan.rows.length,
    matchedCount: 0,
    skippedCount: 0,
    skipped: [],
    header: plan.header,
    identifierHeader: plan.identifierHeader,
    timestampHeader: plan.timestampHeader,
    answers: plan.answers.map(({ index: _index, ...a }) => a),
    ignored: plan.ignored,
    updated: 0,
    preview: [],
  };
  if (!plan.fileOk) return report;

  const byId = await rowsByIdentifier(view, identifier.key);
  const { cells, skipped, matched } = collectCells(plan, byId, identifier);
  report.matchedCount = matched.length;
  report.skippedCount = skipped.length;
  report.skipped = skipped.slice(0, SKIPPED_ROWS_LIMIT);
  report.preview = matched.slice(0, PREVIEW_ROWS);
  if (opts.dryRun || !cells.length) return report;

  // Create the new columns, then write every value under its column's key.
  const keyByHeader = new Map(plan.answers.filter((a) => !a.isNew).map((a) => [a.header, a.key!]));
  for (const a of plan.answers.filter((a) => a.isNew)) {
    const col = await addViewColumn(viewId, { name: a.name, type: a.type, required: false, options: [] });
    keyByHeader.set(a.header, col.key);
  }
  const list = cells.map((c) => ({ recordId: c.recordId, columnKey: keyByHeader.get(c.header)!, value: c.value }));
  for (let i = 0; i < list.length; i += 500) report.updated += await setViewCells(viewId, list.slice(i, i + 500));
  return report;
}

/** Turns responses into cell values: the last response for a row and question wins. */
function collectCells(plan: ResponsePlan, byId: Map<string, string[]>, identifier: Column) {
  const latest = new Map<string, { recordId: string; header: string; value: CellValue }>();
  const skipped: SkippedRow[] = [];
  const matched: ResponsesReport["preview"] = [];
  for (const row of plan.rows) {
    const ids = byId.get(normalizeIdentifier(row.identifier));
    if (!ids) {
      const message = row.identifier.trim()
        ? `No row in this view has ${identifier.name} "${row.identifier.trim()}"`
        : `${identifier.name} is empty`;
      skipped.push({ line: row.line, cells: row.cells, errors: [{ column: plan.identifierHeader ?? undefined, message }] });
      continue;
    }
    const values: { header: string; value: CellValue }[] = [];
    const errors: SkippedRow["errors"] = [];
    for (const a of plan.answers) {
      const r = parseValue({ type: a.type, required: false, options: [] }, row.cells[a.index] ?? "");
      if (r.ok) values.push({ header: a.header, value: r.value });
      else errors.push({ column: a.header, message: `${a.name} ${r.error}` });
    }
    if (errors.length) {
      skipped.push({ line: row.line, cells: row.cells, errors });
      continue;
    }
    for (const recordId of ids) for (const v of values) latest.set(`${recordId}\u0000${v.header}`, { recordId, ...v });
    matched.push({ identifier: row.identifier.trim(), values: Object.fromEntries(plan.answers.map((a) => [a.name, row.cells[a.index] ?? ""])) });
  }
  return { cells: [...latest.values()], skipped, matched };
}

/**
 * One response pushed by a Google Apps Script or Power Automate flow, authorized only by the form's token.
 * Answers are matched to the view's own columns by question title; unknown questions are ignored and listed.
 * Setting the same answers again changes nothing, so retries are safe.
 */
export async function submitResponse(
  token: string,
  input: { identifier: string; answers: Record<string, unknown> },
): Promise<{ recordIds: string[]; updated: number; ignored: string[] }> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw notFound("Form not found");
  const [row] = await db().select().from(viewForms).where(eq(viewForms.tokenHash, hashToken(token)));
  if (!row) throw notFound("Form not found");
  const { view, all } = await viewAndColumns(row.viewId);
  const identifier = all.find((c) => c.key === row.identifierKey);
  if (!identifier) throw badRequest(`The form's identifier column "${row.identifierKey}" no longer exists`);
  if (!input.identifier.trim()) throw badRequest(`${identifier.name} is required`);

  const titles = Object.keys(input.answers);
  const match = matchHeaders(
    titles,
    view.columns.map((c) => ({ ...c, required: false })),
  );
  if (match.issues.length) throw badRequest(match.issues.map((i) => `${i.column}: ${i.message}`).join("; "));
  const ignored = titles.filter((_, i) => !match.byPosition[i]);

  // The row: the view's rows (its filter and row limit) whose identifier equals the given one.
  const filter = {
    type: "group" as const,
    conjunction: "and" as const,
    children: [view.filter, { type: "condition" as const, columnKey: identifier.key, operator: "equals" as const, value: input.identifier.trim() }],
  };
  const scopes = view.rowLimit != null ? [{ filter: view.filter, sorts: view.sorts, limit: view.rowLimit, scope: view.parentScope }] : undefined;
  const { records } = await queryRecords(view.databaseId, { filter, pageSize: 50, includeTotal: false, viewId: view.id, scopes });
  if (!records.length) throw notFound(`No row in this view has ${identifier.name} "${input.identifier.trim()}"`);

  const cells = records.flatMap((r) =>
    titles.flatMap((title, i) => {
      const col = match.byPosition[i];
      return col ? [{ recordId: r.id, columnKey: col.key, value: input.answers[title] }] : [];
    }),
  );
  const updated = cells.length ? await setViewCells(view.id, cells) : 0;
  return { recordIds: records.map((r) => r.id), updated, ignored };
}
