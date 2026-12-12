import { assertView } from "@/lib/access";
import { handler, idParam } from "@/lib/api";
import { viewImpact } from "@/lib/view-delete";

/** What deleting the view would remove, for the confirmation dialog. */
export const GET = handler(async (_req, p, auth) => {
  const id = idParam(p.viewId, "view id");
  await assertView(auth, id);
  return Response.json(await viewImpact(id));
});
