import { z } from "zod";
import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { mergeViewColumn, previewMerge } from "@/lib/view-merge";

/** What merging the view column into the database would do (new column or conflict, with counts). */
export const GET = handler(async (_req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await previewMerge(viewId, intParam(p.columnId, "column id")));
});

const mergeInput = z.object({ force: z.boolean().optional(), removeFromView: z.boolean().optional() });

/** Merges the view column into the database. 409 (with the preview as details) when a column exists and force isn't set. */
export const POST = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await mergeViewColumn(viewId, intParam(p.columnId, "column id"), await body(req, mergeInput)));
});
