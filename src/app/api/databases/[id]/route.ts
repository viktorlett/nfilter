import { assertDatabase } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { deleteDatabaseWithData } from "@/lib/database-delete";
import { getDatabase, updateDatabase } from "@/lib/repo";
import { updateDatabaseInput } from "@/lib/schemas";

export const GET = handler(async (_req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  return Response.json(await getDatabase(idParam(p.id)));
});

export const PATCH = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const id = idParam(p.id);
  await updateDatabase(id, await body(req, updateDatabaseInput));
  return Response.json(await getDatabase(id));
});

/**
 * Deletes the database with its views, view-to-view links, rows and columns, and says what was deleted.
 * 409 (nothing deleted) when the database or one of its views has actions; details.blockers names them.
 */
export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  return Response.json(await deleteDatabaseWithData(idParam(p.id)));
});
