import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { getView } from "@/lib/repo";
import { formInput } from "@/lib/schemas";
import { createForm } from "@/lib/view-forms";

/** The view's forms. */
export const GET = handler(async (_req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json((await getView(viewId)).forms);
});

/** Links a form. The answer carries the webhook token; it is never shown again (rotate to get a new one). */
export const POST = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await createForm(viewId, await body(req, formInput)), { status: 201 });
});
