import { assertDatabase } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { createRecord } from "@/lib/repo";
import { recordInput } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const { data } = await body(req, recordInput);
  return Response.json(await createRecord(idParam(p.id), data), { status: 201 });
});
