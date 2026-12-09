import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { createRecord } from "@/lib/repo";
import { recordInput } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const { data } = await body(req, recordInput);
  return Response.json(await createRecord(intParam(p.id), data), { status: 201 });
});
