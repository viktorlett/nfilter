import { assertView } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { updateFormInput } from "@/lib/schemas";
import { deleteForm, updateForm } from "@/lib/view-forms";

export const PATCH = handler(async (req, p, auth) => {
  const viewId = idParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json(await updateForm(viewId, idParam(p.formId, "form id"), await body(req, updateFormInput)));
});

export const DELETE = handler(async (_req, p, auth) => {
  const viewId = idParam(p.viewId, "view id");
  await assertView(auth, viewId);
  await deleteForm(viewId, idParam(p.formId, "form id"));
  return new Response(null, { status: 204 });
});
