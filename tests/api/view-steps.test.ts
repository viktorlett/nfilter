import { describe, expect, it } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import { sql } from "drizzle-orm";
import * as dbs from "@/app/api/databases/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as impact from "@/app/api/views/[viewId]/impact/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as viewColumn from "@/app/api/views/[viewId]/columns/[columnId]/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import { db } from "@/lib/db";
import { MAX_VIEW_COLUMNS } from "@/lib/types";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

type Row = { id: string; data: Record<string, unknown>; viewData?: Record<string, unknown> };
type Col = { id: string; key: string; name: string; type: string; options: string[]; position: number };

const mkView = (id: string, json: object) => call(views.POST, { method: "POST", params: { id }, json: { filter: and(), sorts: [], ...json } });
/** The rows a view shows: its saved filter, with its own columns. */
const rows = async (id: string, viewId: string) => {
  const { filter } = (await call(view.GET, { params: { viewId } })).data;
  return (await call(query.POST, { method: "POST", params: { id }, json: { viewId, filter, pageSize: 50 } })).data.records as Row[];
};
const names = (list: Row[]) => list.map((r) => r.data.full_name).sort();
const valueCount = async () => Number(((await db().execute(sql`SELECT COUNT(*) AS n FROM nf_view_cell_values`)) as unknown as [[{ n: number }]])[0][0].n);

/** "Paid" (Pro + Enterprise) with a "Replied" choice column: An and Chi said Yes, Dung said No. */
async function setup() {
  const id = await seedCustomers();
  const paid = (await mkView(id, { name: "Paid", filter: and(cond("plan", "is_any_of", ["Pro", "Enterprise"])) })).data.id as string;
  await call(viewColumns.POST, { method: "POST", params: { viewId: paid }, json: { name: "Replied", type: "select", options: ["Yes", "No"] } });
  await call(viewColumns.POST, { method: "POST", params: { viewId: paid }, json: { name: "Notes", type: "text" } });
  const all = await rows(id, paid);
  const rid = (name: string) => all.find((r) => r.data.full_name === name)!.id;
  await call(cells.PUT, {
    method: "PUT",
    params: { viewId: paid },
    json: {
      cells: [
        { recordId: rid("An Nguyen"), columnKey: "replied", value: "Yes" },
        { recordId: rid("Chi Le"), columnKey: "replied", value: "Yes" },
        { recordId: rid("Dung Pham"), columnKey: "replied", value: "No" },
        { recordId: rid("An Nguyen"), columnKey: "notes", value: "Call back" },
      ],
    },
  });
  return { id, paid, rid, paidRows: names(all) };
}

describe("a view made as the next step of another", () => {
  it("carries copies of the view's columns and values, and narrows with one more decision", async () => {
    const { id, paid } = await setup();
    const parent = (await call(view.GET, { params: { viewId: paid } })).data;
    const res = await mkView(id, { name: "Replied yes", fromViewId: paid, filter: and(cond("replied", "equals", "Yes")) });
    expect(res.status).toBe(201);
    const child = res.data;
    expect(child).toMatchObject({ parentViewId: paid, parentFilter: parent.filter });
    expect(child.filter).toEqual(and(parent.filter, and(cond("replied", "equals", "Yes"))));
    // Same keys, names, types, options and order; new ids.
    const shape = (c: Col) => ({ key: c.key, name: c.name, type: c.type, options: c.options, position: c.position });
    expect(child.columns.map(shape)).toEqual(parent.columns.map(shape));
    expect(child.columns.map((c: Col) => c.id)).not.toEqual(parent.columns.map((c: Col) => c.id));
    // The filter on the carried column works at once, with the copied values.
    const list = await rows(id, child.id);
    expect(names(list)).toEqual(["An Nguyen", "Chi Le"]);
    expect(list.find((r) => r.data.full_name === "An Nguyen")!.viewData).toMatchObject({ replied: "Yes", notes: "Call back" });
    expect((await call(views.GET, { params: { id } })).data.find((v: { id: string }) => v.id === child.id).parentViewId).toBe(paid);
  });

  it("keeps the copies independent of the view they came from", async () => {
    const { id, paid, rid } = await setup();
    const child = (await mkView(id, { name: "Step 2", fromViewId: paid })).data;
    await call(cells.PUT, { method: "PUT", params: { viewId: paid }, json: { cells: [{ recordId: rid("An Nguyen"), columnKey: "notes", value: "Changed" }] } });
    await call(viewColumn.PATCH, { method: "PATCH", params: { viewId: child.id, columnId: child.columns[1].id }, json: { name: "Step notes" } });
    const an = (await rows(id, child.id)).find((r) => r.data.full_name === "An Nguyen")!;
    expect(an.viewData).toMatchObject({ notes: "Call back" });
    expect((await call(view.GET, { params: { viewId: paid } })).data.columns[1].name).toBe("Notes");
    // An empty step shows the same rows as the view it came from.
    expect(names(await rows(id, child.id))).toEqual(names(await rows(id, paid)));
  });

  it("can carry the columns without their values, or no columns at all", async () => {
    const { id, paid } = await setup();
    const before = await valueCount();
    const empty = (await mkView(id, { name: "Empty", fromViewId: paid, copyValues: false })).data;
    expect(empty.columns).toHaveLength(2);
    expect(await valueCount()).toBe(before);
    const bare = (await mkView(id, { name: "Bare", fromViewId: paid, carryColumns: false })).data;
    expect(bare.columns).toEqual([]);
    expect(bare.parentViewId).toBe(paid);
  });

  it("refuses to leave the columns behind when the filter uses them", async () => {
    const { id, paid } = await setup();
    const res = await mkView(id, { name: "X", fromViewId: paid, carryColumns: false, filter: and(cond("replied", "equals", "Yes")) });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/carried over/);
  });

  it("carries a full set of columns (the per-view limit) in one go", async () => {
    const id = await seedCustomers();
    const a = (await mkView(id, { name: "A" })).data.id as string;
    for (let i = 0; i < MAX_VIEW_COLUMNS; i++) await call(viewColumns.POST, { method: "POST", params: { viewId: a }, json: { name: `C${i}`, type: "text" } });
    const child = (await mkView(id, { name: "B", fromViewId: a })).data;
    expect(child.columns).toHaveLength(MAX_VIEW_COLUMNS);
    expect((await call(viewColumns.POST, { method: "POST", params: { viewId: child.id }, json: { name: "One more", type: "text" } })).status).toBe(400);
  });

  it("locks the inherited conditions and the parent", async () => {
    const { id, paid } = await setup();
    const child = (await mkView(id, { name: "Step", fromViewId: paid, filter: and(cond("replied", "equals", "Yes")) })).data;
    const patch = (json: object) => call(view.PATCH, { method: "PATCH", params: { viewId: child.id }, json });
    // Changing this step's conditions is fine; dropping the inherited part isn't.
    expect((await patch({ filter: and(child.parentFilter, and(cond("replied", "equals", "No"))) })).status).toBe(200);
    expect((await patch({ filter: and(cond("replied", "equals", "No")) })).status).toBe(400);
    const moved = await patch({ parentViewId: null });
    expect(moved.status).toBe(400);
    expect(moved.data.error).toMatch(/can't be changed/);
    expect((await call(view.GET, { params: { viewId: child.id } })).data.parentViewId).toBe(paid);
  });

  it("keeps a step when its parent is deleted, and deleting a step leaves the parent alone", async () => {
    const { id, paid, paidRows } = await setup();
    const child = (await mkView(id, { name: "Step", fromViewId: paid, filter: and(cond("replied", "equals", "Yes")) })).data;
    const grandchild = (await mkView(id, { name: "Step 3", fromViewId: child.id })).data;

    expect((await call(view.DELETE, { method: "DELETE", params: { viewId: grandchild.id } })).status).toBe(200);
    expect(names(await rows(id, paid))).toEqual(paidRows);
    expect((await call(view.GET, { params: { viewId: paid } })).data.columns).toHaveLength(2);

    expect((await call(impact.GET, { params: { viewId: paid } })).data.childViews).toBe(1);
    await call(view.DELETE, { method: "DELETE", params: { viewId: paid } });
    const kept = (await call(view.GET, { params: { viewId: child.id } })).data;
    expect(kept).toMatchObject({ parentViewId: null, filter: child.filter, parentFilter: child.parentFilter });
    expect(kept.columns).toHaveLength(2);
    expect(names(await rows(id, child.id))).toEqual(["An Nguyen", "Chi Le"]);
  });

  it("only starts from a view of the same database and workspace", async () => {
    const { id, paid } = await setup();
    const other = (await call(dbs.POST, { method: "POST", json: { name: "Other", columns: [{ name: "Name", type: "text" }] } })).data.id as string;
    expect((await mkView(other, { name: "X", fromViewId: paid })).status).toBe(400);
    expect((await mkView(id, { name: "X", fromViewId: MISSING_ID })).status).toBe(404);

    const intruder = await createUser("intruder@example.com");
    const theirDb = await seedCustomers({ workspaceId: intruder.workspaceId });
    const res = await call(views.POST, { method: "POST", params: { id: theirDb }, json: { name: "Steal", filter: and(), sorts: [], fromViewId: paid }, cookie: intruder.cookie });
    expect(res.status).toBe(404);
  });
});
