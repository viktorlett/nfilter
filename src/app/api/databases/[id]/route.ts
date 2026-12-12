import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { deleteDatabaseWithData } from "@/lib/database-delete";
import { getDatabase, updateDatabase } from "@/lib/repo";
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

/**
 * Deletes the database with its views, view-to-view links, rows and columns, and says what was deleted.
 * 409 (nothing deleted) when the database or one of its views has actions; details.blockers names them.
 */
export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  return Response.json(await deleteDatabaseWithData(intParam(p.id)));
});
