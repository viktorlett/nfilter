import { assertView } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { importResponses } from "@/lib/view-forms";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Imports a responses CSV (exported from Google Forms / Sheets or Microsoft Forms) into the view's own columns.
 * ?dryRun=1 checks and previews without writing; ?createColumns=1 adds view columns for new questions.
 * Answers 422 when the file itself can't be used (no identifier column, too many new columns, bad CSV).
 */
export const POST = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw badRequest('Upload a CSV file in the "file" field');
  if (file.size > MAX_BYTES) throw badRequest("File is larger than 20 MB");
  const sp = new URL(req.url).searchParams;
  const report = await importResponses(viewId, intParam(p.formId, "form id"), await file.text(), {
    dryRun: sp.get("dryRun") === "1",
    createColumns: sp.get("createColumns") === "1",
  });
  return Response.json(report, { status: report.fileOk ? 200 : 422 });
});
