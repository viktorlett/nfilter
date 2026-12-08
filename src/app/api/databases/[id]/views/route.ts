import { body, handler, intParam } from "@/lib/api";
import { createView, listViews } from "@/lib/repo";
import { viewInput } from "@/lib/schemas";

export const GET = handler(async (_req, p) => Response.json(await listViews(intParam(p.id))));

export const POST = handler(async (req, p) => {
  const view = await createView(intParam(p.id), await body(req, viewInput));
  return Response.json(view, { status: 201 });
});
