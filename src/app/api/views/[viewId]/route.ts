import { body, handler, intParam } from "@/lib/api";
import { deleteView, getView, updateView } from "@/lib/repo";
import { updateViewInput } from "@/lib/schemas";

export const GET = handler(async (_req, p) => Response.json(await getView(intParam(p.viewId, "view id"))));

export const PATCH = handler(async (req, p) =>
  Response.json(await updateView(intParam(p.viewId, "view id"), await body(req, updateViewInput))),
);

export const DELETE = handler(async (_req, p) => {
  await deleteView(intParam(p.viewId, "view id"));
  return new Response(null, { status: 204 });
});
