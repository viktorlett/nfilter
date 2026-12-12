import { assertDatabase } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { addColumn } from "@/lib/repo";
import { columnInput } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const col = await addColumn(idParam(p.id), await body(req, columnInput));
  return Response.json(col, { status: 201 });
});
