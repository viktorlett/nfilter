import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { updateFormInput } from "@/lib/schemas";
import { deleteForm, updateForm } from "@/lib/view-forms";

export const PATCH = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await updateForm(viewId, intParam(p.formId, "form id"), await body(req, updateFormInput)));
});

export const DELETE = handler(async (_req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  await deleteForm(viewId, intParam(p.formId, "form id"));
  return new Response(null, { status: 204 });
});
