import { assertDatabase } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { deleteRecords, updateRecord } from "@/lib/repo";
import { recordInput } from "@/lib/schemas";

export const PATCH = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const { data } = await body(req, recordInput);
  await updateRecord(idParam(p.id), idParam(p.recordId, "row id"), data);
  return Response.json({ ok: true });
});

export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  await deleteRecords(idParam(p.id), [idParam(p.recordId, "row id")]);
  return new Response(null, { status: 204 });
});
