import { z } from "zod";
import { body, handler, intParam } from "@/lib/api";
import { deleteRecords } from "@/lib/repo";

export const POST = handler(async (req, p) => {
  const { ids } = await body(req, z.object({ ids: z.array(z.number().int().positive()).max(5000) }));
  return Response.json({ deleted: await deleteRecords(intParam(p.id), ids) });
});
