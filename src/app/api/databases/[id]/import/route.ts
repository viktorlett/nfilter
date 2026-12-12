import { assertDatabase } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { MAX_COLUMNS } from "@/lib/column-type";
import { parseCsvForDatabase, readCsvHeader } from "@/lib/csv";
import { badRequest } from "@/lib/errors";
import { PREVIEW_ROWS } from "@/lib/import-preview";
import { createDraftColumns, draftColumnsFromHeader, getDatabase, insertRecords } from "@/lib/repo";
import { SKIPPED_ROWS_LIMIT } from "@/lib/skipped-rows";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * POST multipart/form-data with a "file" field.
 *
 * Query options:
 * - dryRun=1: only check, import nothing. A successful check also returns `preview`, the first rows as they
 *   would be stored.
 * - skipInvalid=1: import every valid row and skip rows with problems, instead of refusing the whole file.
 *   Problems with the file itself (unreadable, missing required or ambiguous columns) still refuse it.
 *
 * Every answer has { ok, fileOk, inserted, totalRows, validCount, skippedCount, issues, columns, ignored }:
 * `columns` says which CSV header each database column was read from, `ignored` lists extra headers.
 * With skipInvalid, `skipped` holds the first skipped rows (line, original cells, reasons) and `header` the
 * file's header row, enough to give the user the skipped rows back as a CSV.
 * Refusals are 422: strict mode with any bad row, or a bad file in either mode.
 *
 * A database with no columns gets them from the file: one text column per header, made only when the import
 * goes ahead (not on a dry run or a refusal). `newColumns` lists their names; their types can be changed later.
 */
export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const id = intParam(p.id);
  const db = await getDatabase(id);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw badRequest('Upload a CSV file in the "file" field');
  if (file.size > MAX_BYTES) throw badRequest("File is larger than 20 MB");
  const text = await file.text();
  const params = new URL(req.url).searchParams;
  const header = db.columns.length ? [] : readCsvHeader(text);
  if (header.length > MAX_COLUMNS) throw badRequest(`The file has ${header.length} columns; a database can have at most ${MAX_COLUMNS}`);
  const drafts = header.length ? await draftColumnsFromHeader(id, header) : [];
  const result = drafts.length ? parseCsvForDatabase(text, drafts, { positional: true }) : parseCsvForDatabase(text, db.columns);
  const newColumns = drafts.length ? { newColumns: drafts.map((c) => c.name) } : {};
  const dryRun = params.get("dryRun") === "1";
  const skipInvalid = params.get("skipInvalid") === "1";

  const report = {
    fileOk: result.fileOk,
    totalRows: result.totalRows,
    validCount: result.validRows.length,
    skippedCount: result.invalidRows.length,
    issues: result.issues,
    columns: result.columns,
    ignored: result.ignored,
    ...newColumns,
  };
  if (!result.fileOk || (!result.ok && !skipInvalid)) {
    return Response.json({ ok: false, inserted: 0, ...report }, { status: 422 });
  }

  const rows = result.validRows;
  const skipped = skipInvalid ? { skipped: result.invalidRows.slice(0, SKIPPED_ROWS_LIMIT), header: result.header } : {};
  if (dryRun) return Response.json({ ok: true, inserted: 0, ...report, ...skipped, preview: rows.slice(0, PREVIEW_ROWS) });
  if (drafts.length) await createDraftColumns(id, drafts); // same keys as the parsed rows
  const inserted = rows.length ? await insertRecords(id, rows) : 0;
  return Response.json({ ok: true, inserted, ...report, ...skipped });
});
