import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { setViewCells } from "@/lib/repo";
import { cellsInput } from "@/lib/schemas";

/** Sets values of the view's own columns: { cells: [{ recordId, columnKey, value }] }. All or nothing. */
export const PUT = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  const { cells } = await body(req, cellsInput);
  return Response.json({ ok: true, updated: await setViewCells(viewId, cells) });
});
