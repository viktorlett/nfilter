import { handler, intParam } from "@/lib/api";
import { recordsToCsvChunk } from "@/lib/csv";
import { badRequest } from "@/lib/errors";
import { fileName } from "@/lib/http";
import { getDatabase, getView, iterateRecords } from "@/lib/repo";
import { filterGroup, sortRules } from "@/lib/schemas";
import { emptyFilter } from "@/lib/types";

/**
 * GET ?viewId=12                  -> export a saved view
 * GET ?filter=<json>&sorts=<json> -> export the current (unsaved) filter
 * GET                              -> export every row
 */
export const GET = handler(async (req, p) => {
  const id = intParam(p.id);
  const db = await getDatabase(id);
  const sp = new URL(req.url).searchParams;
  let filter = emptyFilter();
  let sorts: ReturnType<typeof sortRules.parse> = [];
  let label = "all";
  if (sp.get("viewId")) {
    const view = await getView(intParam(sp.get("viewId"), "view id"));
    if (view.databaseId !== id) throw badRequest("View belongs to another database");
    ({ filter, sorts } = view);
    label = view.name;
  } else {
    try {
      if (sp.get("filter")) filter = filterGroup.parse(JSON.parse(sp.get("filter")!));
      if (sp.get("sorts")) sorts = sortRules.parse(JSON.parse(sp.get("sorts")!));
    } catch {
      throw badRequest("Invalid filter or sorts");
    }
    if (filter.children.length) label = "filtered";
  }

  const records = iterateRecords(id, filter, sorts);
  let first = true;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await records.next();
      if (done) {
        if (first) controller.enqueue(encoder.encode("\uFEFF" + recordsToCsvChunk(db.columns, [], true)));
        controller.close();
        return;
      }
      const chunk = recordsToCsvChunk(db.columns, value, first);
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
