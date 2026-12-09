import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { deleteColumn, updateColumn } from "@/lib/repo";
import { updateColumnInput } from "@/lib/schemas";

export const PATCH = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  await updateColumn(intParam(p.id), intParam(p.columnId, "column id"), await body(req, updateColumnInput));
  return Response.json({ ok: true });
});

export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  await deleteColumn(intParam(p.id), intParam(p.columnId, "column id"));
  return new Response(null, { status: 204 });
});
