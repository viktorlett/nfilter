import { assertDatabase } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { retypeColumn } from "@/lib/column-retype";
import { deleteColumn, updateColumn } from "@/lib/repo";
import { updateColumnInput } from "@/lib/schemas";

/**
 * Changes a column. With `type`, the column's type changes and every existing value is read again as that type
 * (`options` then are the select options, made from the values when left out). Values that don't fit refuse the
 * change with 422 and `details` listing the first of them, unless `invalidValues: "clear"` empties those cells.
 * `?dryRun=1` (with `type`) changes nothing and answers what would happen: { retype }.
 */
export const PATCH = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const databaseId = intParam(p.id);
  const columnId = intParam(p.columnId, "column id");
  const { type, invalidValues, ...rest } = await body(req, updateColumnInput);
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  if (!type) {
    await updateColumn(databaseId, columnId, rest);
    return Response.json({ ok: true });
  }
  const { options, ...others } = rest;
  const retype = await retypeColumn(databaseId, columnId, { type, options, invalidValues, dryRun });
  if (!dryRun) await updateColumn(databaseId, columnId, others);
  return Response.json({ ok: true, retype });
});

export const DELETE = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  await deleteColumn(intParam(p.id), intParam(p.columnId, "column id"));
  return new Response(null, { status: 204 });
});
