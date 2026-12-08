import { body, handler, intParam } from "@/lib/api";
import { addColumn } from "@/lib/repo";
import { columnInput } from "@/lib/schemas";

export const POST = handler(async (req, p) => {
  const col = await addColumn(intParam(p.id), await body(req, columnInput));
  return Response.json(col, { status: 201 });
});
