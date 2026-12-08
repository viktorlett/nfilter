import { body, handler } from "@/lib/api";
import { createDatabase, listDatabases } from "@/lib/repo";
import { createDatabaseInput } from "@/lib/schemas";

export const GET = handler(async () => Response.json(await listDatabases()));

export const POST = handler(async (req) => {
  const input = await body(req, createDatabaseInput);
  const id = await createDatabase(input);
  return Response.json({ id }, { status: 201 });
});
