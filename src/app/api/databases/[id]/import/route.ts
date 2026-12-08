import { handler, intParam } from "@/lib/api";
import { parseCsvForDatabase } from "@/lib/csv";
import { badRequest } from "@/lib/errors";
import { getDatabase, insertRecords } from "@/lib/repo";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * POST multipart/form-data with a "file" field.
 * Add ?dryRun=1 to only validate. Returns { ok, inserted, totalRows, issues }.
 */
export const POST = handler(async (req, p) => {
  const id = intParam(p.id);
  const db = await getDatabase(id);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw badRequest('Upload a CSV file in the "file" field');
  if (file.size > MAX_BYTES) throw badRequest("File is larger than 20 MB");
  const result = parseCsvForDatabase(await file.text(), db.columns);
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  if (!result.ok) {
    return Response.json({ ok: false, inserted: 0, totalRows: result.totalRows, issues: result.issues }, { status: 422 });
  }
  const inserted = dryRun ? 0 : await insertRecords(id, result.rows);
  return Response.json({ ok: true, inserted, totalRows: result.totalRows, issues: [] });
});
