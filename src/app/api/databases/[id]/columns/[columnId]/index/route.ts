import { assertDatabase } from "@/lib/access";
import type { Auth } from "@/lib/auth";
import { handler, intParam } from "@/lib/api";
import { disableIndex, enableIndex } from "@/lib/indexing";
import { getColumns } from "@/lib/repo";
import { notFound } from "@/lib/errors";

async function column(p: Record<string, string>, auth: Auth) {
  await assertDatabase(auth, intParam(p.id));
  const col = (await getColumns(intParam(p.id))).find((c) => c.id === intParam(p.columnId, "column id"));
  if (!col) throw notFound("Column not found");
  return col;
}

/** Turns the column's lookup index on. Existing rows are indexed in the background. */
export const PUT = handler(async (_req, p, auth) => {
  const col = await column(p, auth);
  const status = await enableIndex(col.id);
  return Response.json({ indexStatus: status });
});

/** Turns the column's lookup index off and deletes its rows. Filters keep working, only slower. */
export const DELETE = handler(async (_req, p, auth) => {
  const col = await column(p, auth);
  await disableIndex(col.id);
  return Response.json({ indexStatus: "none" });
});
