import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { templateInput } from "@/lib/schemas";
import { createTemplate, listTemplates } from "@/lib/templates";

/** The workspace's message templates. ?viewId= lists the workspace-wide ones plus that view's. */
export const GET = handler(async (req, _p, auth) => {
  const raw = new URL(req.url).searchParams.get("viewId");
  const viewId = raw ? intParam(raw, "view id") : undefined;
  if (viewId) await assertView(auth, viewId);
  return Response.json(await listTemplates(auth.workspaceId, viewId));
});

/** Saves a template for the workspace, or (with viewId) for one view. */
export const POST = handler(async (req, _p, auth) => {
  const input = await body(req, templateInput);
  if (input.viewId) await assertView(auth, input.viewId);
  return Response.json(await createTemplate(auth.workspaceId, auth.user.id, input), { status: 201 });
});
