import { assertView } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { addViewColumn } from "@/lib/repo";
import { columnInput } from "@/lib/schemas";

/** Adds a column that exists only in this view. */
export const POST = handler(async (req, p, auth) => {
  const viewId = idParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await addViewColumn(viewId, await body(req, columnInput)), { status: 201 });
});
