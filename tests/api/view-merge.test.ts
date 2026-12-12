import { describe, expect, it } from "vitest";
import { uuidSql } from "@/lib/uuid-sql";
import { MISSING_ID } from "../helpers/ids";
import { sql } from "drizzle-orm";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import * as merge from "@/app/api/views/[viewId]/columns/[columnId]/merge/route";
import { db } from "@/lib/db";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

type Row = { id: string; data: Record<string, unknown>; viewData?: Record<string, unknown> };
type Col = { id: string; key: string; name: string; type: string; options: string[]; indexStatus: string };

const all = async (id: string, json: object = {}) => (await call(query.POST, { method: "POST", params: { id }, json: { pageSize: 50, ...json } })).data.records as Row[];
const byName = (rows: Row[]) => Object.fromEntries(rows.map((r) => [r.data.full_name as string, r]));
const dbColumns = async (id: string) => (await call(database.GET, { params: { id } })).data.columns as Col[];
const preview = (viewId: string, columnId: string) => call(merge.GET, { params: { viewId, columnId } });
const doMerge = (viewId: string, columnId: string, json: object = {}) => call(merge.POST, { method: "POST", params: { viewId, columnId }, json });

/** A "Campaign" view with its own column, values for some rows. */
async function setup(col: object, values: Record<string, unknown>) {
  const id = await seedCustomers();
  const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Campaign", filter: and(), sorts: [] } })).data.id as string;
  const created = (await call(viewColumns.POST, { method: "POST", params: { viewId }, json: col })).data as Col;
  const rows = byName(await all(id));
  const list = Object.entries(values).map(([name, value]) => ({ recordId: rows[name].id, columnKey: created.key, value }));
  expect((await call(cells.PUT, { method: "PUT", params: { viewId }, json: { cells: list } })).status).toBe(200);
  return { id, viewId, col: created, rows };
}

describe("merging a view column into the database", () => {
  it("adds a database column and writes the view's values only into rows that have one", async () => {
    const { id, viewId, col } = await setup({ name: "Stage", type: "select", options: ["New", "Won"] }, { "An Nguyen": "Won", "Chi Le": "New" });
    const before = byName(await all(id));

    const p = await preview(viewId, col.id);
    expect(p.data).toMatchObject({ case: "new", target: null, values: 2, filled: 2, overwritten: 0, skipped: 0 });

    const res = await doMerge(viewId, col.id);
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ written: 2, removedFromView: false });
    const dbCol = (await dbColumns(id)).find((c) => c.name === "Stage")!;
    expect(dbCol).toMatchObject({ type: "select", options: ["New", "Won"] });
    expect(dbCol.key).not.toBe(col.key); // the view keeps its own column, so the keys differ

    const after = byName(await all(id));
    expect(after["An Nguyen"].data).toEqual({ ...before["An Nguyen"].data, [dbCol.key]: "Won" });
    expect(after["Chi Le"].data[dbCol.key]).toBe("New");
    expect(after["Binh Tran"].data).toEqual(before["Binh Tran"].data); // no value in the view: untouched
    // Filtering on the new database column works (indexed or not).
    expect((await all(id, { filter: and(cond(dbCol.key, "equals", "Won")) })).map((r) => r.data.full_name)).toEqual(["An Nguyen"]);
    // The view keeps its own copy.
    expect((await call(view.GET, { params: { viewId } })).data.columns).toHaveLength(1);
  });

  it("can move the column: removes it from the view and points the view's filter at the database column", async () => {
    const { id, viewId, col } = await setup({ name: "Score", type: "number" }, { "An Nguyen": 5, "Dung Pham": 2 });
    await call(view.PATCH, { method: "PATCH", params: { viewId }, json: { filter: and(cond(col.key, "gt", "1")), sorts: [{ columnKey: col.key, direction: "desc" }] } });
    const res = await doMerge(viewId, col.id, { removeFromView: true });
    expect(res.data).toMatchObject({ written: 2, removedFromView: true });
    const after = (await call(view.GET, { params: { viewId } })).data;
    expect(after.columns).toEqual([]);
    expect(res.data.databaseColumn.key).toBe(col.key); // nothing else uses the key, so it is kept
    expect(after.filter.children[0].columnKey).toBe(col.key);
    expect(Number(((await db().execute(sql`SELECT COUNT(*) AS n FROM nf_view_cell_values`)) as unknown as [[{ n: number }]])[0][0].n)).toBe(0);
    expect((await all(id, { filter: after.filter, sorts: after.sorts })).map((r) => r.data.full_name)).toEqual(["An Nguyen", "Dung Pham"]);
  });

  it("asks for force when the database has the column, then overwrites and fills with exact counts", async () => {
    // "Lifetime-value" matches the database's "Lifetime value" by name. An 1200 -> 1500, Binh 0 -> 0 (same),
    // Dung empty -> 300, Chi "lots" doesn't fit a number and is skipped.
    const { id, viewId, col } = await setup({ name: "Lifetime-value", type: "text" }, { "An Nguyen": "1500", "Binh Tran": "0", "Dung Pham": "300", "Chi Le": "lots" });
    const p = (await preview(viewId, col.id)).data;
    expect(p).toMatchObject({ case: "conflict", target: { key: "lifetime_value" }, values: 4, overwritten: 1, filled: 1, unchanged: 1, skipped: 1, typeDiffers: true });
    expect(p.skippedSample[0]).toMatchObject({ value: "lots" });

    const refused = await doMerge(viewId, col.id);
    expect(refused.status).toBe(409);
    expect(refused.data.details).toMatchObject({ case: "conflict", overwritten: 1 });
    expect(byName(await all(id))["An Nguyen"].data.lifetime_value).toBe(1200);

    const res = await doMerge(viewId, col.id, { force: true });
    expect(res.data).toMatchObject({ written: 2, overwritten: 1, filled: 1, skipped: 1 });
    const rows = byName(await all(id));
    expect(rows["An Nguyen"].data.lifetime_value).toBe(1500);
    expect(rows["Dung Pham"].data.lifetime_value).toBe(300);
    expect(rows["Chi Le"].data.lifetime_value).toBe(9800.5); // skipped value: kept
    expect((await dbColumns(id)).find((c) => c.key === "lifetime_value")!.type).toBe("number");
    // Merging again changes nothing.
    expect((await doMerge(viewId, col.id, { force: true })).data).toMatchObject({ written: 0, unchanged: 3 });
  });

  it("adds missing select options and never erases with empty view values", async () => {
    const { id, viewId, col } = await setup({ name: "Cíty", type: "select", options: ["Hanoi", "Hue"] }, { "Binh Tran": "Hue" });
    await db().execute(sql`INSERT INTO nf_view_cell_values (column_id, record_id, value) SELECT ${uuidSql(col.id)}, id, CAST('""' AS JSON) FROM records WHERE JSON_EXTRACT(data, '$.full_name') = 'An Nguyen'`);
    const p = (await preview(viewId, col.id)).data;
    expect(p).toMatchObject({ case: "conflict", missingOptions: ["Hue"], values: 1 });
    await doMerge(viewId, col.id, { force: true });
    expect((await dbColumns(id)).find((c) => c.key === "city")!.options).toEqual(["Hanoi", "Da Nang", "Singapore", "Hue"]);
    const rows = byName(await all(id));
    expect(rows["Binh Tran"].data.city).toBe("Hue");
    expect(rows["An Nguyen"].data.city).toBe("Hanoi");
  });

  it("finds the conflict when a step view merges the same column a second time", async () => {
    const { id, viewId, col } = await setup({ name: "Stage", type: "text" }, { "An Nguyen": "Called" });
    const step = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Next", filter: and(), sorts: [], fromViewId: viewId } })).data;
    await doMerge(viewId, col.id, { removeFromView: true });
    const p = (await preview(step.id, step.columns[0].id)).data;
    expect(p).toMatchObject({ case: "conflict", target: { name: "Stage" }, unchanged: 1, overwritten: 0 });
    expect((await doMerge(step.id, step.columns[0].id, { force: true, removeFromView: true })).data.written).toBe(0);
    expect((await dbColumns(id)).filter((c) => c.name === "Stage")).toHaveLength(1);
  });

  it("is 404 for a view or column of another workspace or view", async () => {
    const { viewId, col } = await setup({ name: "Stage", type: "text" }, { "An Nguyen": "x" });
    const intruder = await createUser("intruder@example.com");
    expect((await call(merge.GET, { params: { viewId, columnId: col.id }, cookie: intruder.cookie })).status).toBe(404);
    expect((await call(merge.POST, { method: "POST", params: { viewId, columnId: col.id }, json: { force: true }, cookie: intruder.cookie })).status).toBe(404);
    expect((await doMerge(viewId, MISSING_ID)).status).toBe(404);
  });
});
