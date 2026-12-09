import { assertDatabase } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { recordsToCsvChunk } from "@/lib/csv";
import { badRequest } from "@/lib/errors";
import { fileName } from "@/lib/http";
import { getDatabase, getView, iterateRecords } from "@/lib/repo";
import { filterGroup, queryInput, sortRules } from "@/lib/schemas";
import { emptyFilter } from "@/lib/types";
import { columnsForView } from "@/lib/view-columns";

/**
 * GET ?viewId=12                            -> export a saved view, with its own columns
 * GET ?viewId=12&filter=<json>&sorts=<json> -> export a view's rows with an edited (unsaved) filter
 * GET ?filter=<json>&sorts=<json>           -> export the current (unsaved) filter
 * &limit=<n> (empty: none)                   -> only the first n rows (default: the view's row limit)
 * GET                                        -> export every row
 */
export const GET = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const id = intParam(p.id);
  const db = await getDatabase(id);
  const sp = new URL(req.url).searchParams;
  let filter = emptyFilter();
  let sorts: ReturnType<typeof sortRules.parse> = [];
  let label = "all";
  let viewId: number | null = null;
  let limit: number | null = null;
  let columns = db.columns;
  if (sp.get("viewId")) {
    const view = await getView(intParam(sp.get("viewId"), "view id"));
    if (view.databaseId !== id) throw badRequest("View belongs to another database");
    ({ filter, sorts } = view);
    limit = view.rowLimit;
    label = view.name;
    viewId = view.id;
    columns = columnsForView(db.columns, view);
  }
  try {
    if (sp.get("filter")) filter = filterGroup.parse(JSON.parse(sp.get("filter")!));
    if (sp.get("sorts")) sorts = sortRules.parse(JSON.parse(sp.get("sorts")!));
    if (sp.has("limit")) limit = sp.get("limit") ? queryInput.shape.limit.parse(Number(sp.get("limit"))) ?? null : null;
  } catch {
    throw badRequest("Invalid filter, sorts or row limit");
  }
  if (!viewId && filter.children.length) label = "filtered";

  const records = iterateRecords(id, filter, sorts, { viewId, limit });
  let first = true;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await records.next();
      if (done) {
        if (first) controller.enqueue(encoder.encode("\uFEFF" + recordsToCsvChunk(columns, [], true)));
        controller.close();
        return;
      }
      const chunk = recordsToCsvChunk(columns, value, first);
      controller.enqueue(encoder.encode((first ? "\uFEFF" : "") + chunk));
      first = false;
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; ${fileName(`${db.name} - ${label}.csv`)}`,
    },
  });
});
