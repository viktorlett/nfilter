import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { deleteViewColumn, updateViewColumn } from "@/lib/repo";
import { updateColumnInput } from "@/lib/schemas";

/** Renames, reorders or changes the options of one of the view's own columns. */
export const PATCH = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await updateViewColumn(viewId, intParam(p.columnId, "column id"), await body(req, updateColumnInput)));
});

/** Deletes one of the view's own columns and all its values. */
export const DELETE = handler(async (_req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  await deleteViewColumn(viewId, intParam(p.columnId, "column id"));
  return new Response(null, { status: 204 });
});
