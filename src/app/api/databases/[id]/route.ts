import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { deleteDatabase, getDatabase, updateDatabase } from "@/lib/repo";
import { updateDatabaseInput } from "@/lib/schemas";

export const GET = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  return Response.json(await getDatabase(intParam(p.id)));
});

export const PATCH = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const id = intParam(p.id);
  await updateDatabase(id, await body(req, updateDatabaseInput));
  return Response.json(await getDatabase(id));
});

export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  await deleteDatabase(intParam(p.id));
  return new Response(null, { status: 204 });
});
