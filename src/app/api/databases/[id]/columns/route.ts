import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { addColumn } from "@/lib/repo";
import { columnInput } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const col = await addColumn(intParam(p.id), await body(req, columnInput));
  return Response.json(col, { status: 201 });
});
