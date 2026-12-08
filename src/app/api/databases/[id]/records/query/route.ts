import { body, handler, intParam } from "@/lib/api";
import { queryRecords } from "@/lib/repo";
import { queryInput } from "@/lib/schemas";

export const POST = handler(async (req, p) => {
  const input = await body(req, queryInput);
  return Response.json(await queryRecords(intParam(p.id), input));
});
