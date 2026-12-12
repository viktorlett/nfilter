import { assertDatabase } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { queryRecords } from "@/lib/repo";
import { queryInput } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const input = await body(req, queryInput);
  return Response.json(await queryRecords(idParam(p.id), input));
});
