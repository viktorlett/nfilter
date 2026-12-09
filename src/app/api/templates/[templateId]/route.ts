import { body, handler, intParam } from "@/lib/api";
import { updateTemplateInput } from "@/lib/schemas";
import { deleteTemplate, getTemplate, updateTemplate } from "@/lib/templates";

// Templates are looked up within the caller's workspace, so other workspaces' ids answer 404.
export const GET = handler(async (_req, p, auth) =>
  Response.json(await getTemplate(auth.workspaceId, intParam(p.templateId, "template id"))),
);

export const PATCH = handler(async (req, p, auth) =>
  Response.json(await updateTemplate(auth.workspaceId, intParam(p.templateId, "template id"), await body(req, updateTemplateInput))),
);

export const DELETE = handler(async (_req, p, auth) => {
  await deleteTemplate(auth.workspaceId, intParam(p.templateId, "template id"));
  return new Response(null, { status: 204 });
});
