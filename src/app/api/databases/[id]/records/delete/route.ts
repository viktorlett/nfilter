import { assertDatabase } from "@/lib/access";
import { z } from "zod";
import { body, handler, idParam } from "@/lib/api";
import { deleteRecords } from "@/lib/repo";
import { idSchema } from "@/lib/schemas";

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const { ids } = await body(req, z.object({ ids: z.array(idSchema).max(5000) }));
  return Response.json({ deleted: await deleteRecords(idParam(p.id), ids) });
});
