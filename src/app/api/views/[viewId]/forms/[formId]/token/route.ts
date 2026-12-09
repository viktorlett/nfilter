import { assertView } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { rotateFormToken } from "@/lib/view-forms";

/** Replaces the form's webhook token. The old token stops working at once; the new one is shown only now. */
export const POST = handler(async (_req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  return Response.json({ token: await rotateFormToken(viewId, intParam(p.formId, "form id")) });
});
