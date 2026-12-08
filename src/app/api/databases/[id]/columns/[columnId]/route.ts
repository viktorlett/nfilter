import { body, handler, intParam } from "@/lib/api";
import { deleteColumn, updateColumn } from "@/lib/repo";
import { updateColumnInput } from "@/lib/schemas";

export const PATCH = handler(async (req, p) => {
  await updateColumn(intParam(p.id), intParam(p.columnId, "column id"), await body(req, updateColumnInput));
  return Response.json({ ok: true });
});

export const DELETE = handler(async (_req, p) => {
  await deleteColumn(intParam(p.id), intParam(p.columnId, "column id"));
  return new Response(null, { status: 204 });
});
