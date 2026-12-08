import { body, handler, intParam } from "@/lib/api";
import { deleteDatabase, getDatabase, updateDatabase } from "@/lib/repo";
import { updateDatabaseInput } from "@/lib/schemas";

export const GET = handler(async (_req, p) => Response.json(await getDatabase(intParam(p.id))));

export const PATCH = handler(async (req, p) => {
  const id = intParam(p.id);
  await updateDatabase(id, await body(req, updateDatabaseInput));
  return Response.json(await getDatabase(id));
});

export const DELETE = handler(async (_req, p) => {
  await deleteDatabase(intParam(p.id));
  return new Response(null, { status: 204 });
});
