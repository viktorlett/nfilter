import { body, handler } from "@/lib/api";
import { createDatabase, listDatabases } from "@/lib/repo";
import { createDatabaseInput } from "@/lib/schemas";

export const GET = handler(async (_req, _p, auth) => Response.json(await listDatabases(auth.workspaceId)));

export const POST = handler(async (req, _p, auth) => {
  const input = await body(req, createDatabaseInput);
  const id = await createDatabase(auth.workspaceId, input);
  return Response.json({ id }, { status: 201 });
});
