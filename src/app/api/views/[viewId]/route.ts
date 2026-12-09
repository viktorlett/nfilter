import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { getView, updateView } from "@/lib/repo";
import { deleteViewWithData } from "@/lib/view-delete";
import { updateViewInput } from "@/lib/schemas";

export const GET = handler(async (_req, p, auth) => {
  const id = intParam(p.viewId, "view id");
  await assertView(auth, id);
  return Response.json(await getView(id));
});

export const PATCH = handler(async (req, p, auth) => {
  const id = intParam(p.viewId, "view id");
  await assertView(auth, id);
  return Response.json(await updateView(id, await body(req, updateViewInput)));
});

/**
 * Deletes the view and all of its data: its own columns and values, forms, view templates, saved and sent
 * actions and their messages. Database rows are kept. 409 while one of its sends is in progress.
 */
export const DELETE = handler(async (_req, p, auth) => {
  const id = intParam(p.viewId, "view id");
  await assertView(auth, id);
  return Response.json(await deleteViewWithData(id));
});
