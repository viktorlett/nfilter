import { afterEach, describe, expect, it, vi } from "vitest";
import * as database from "@/app/api/databases/[id]/route";
import * as columns from "@/app/api/databases/[id]/columns/route";
import * as column from "@/app/api/databases/[id]/columns/[columnId]/route";
import * as exportCsv from "@/app/api/databases/[id]/export/route";
import * as importCsv from "@/app/api/databases/[id]/import/route";
import * as template from "@/app/api/databases/[id]/template/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as record from "@/app/api/databases/[id]/records/[recordId]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as viewColumn from "@/app/api/views/[viewId]/columns/[columnId]/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import { sql } from "drizzle-orm";
import { mockProvider } from "@/lib/actions/providers/mock";
import { db } from "@/lib/db";
import { MAX_VIEW_COLUMNS } from "@/lib/types";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond, csvForm } from "../helpers/http";

afterEach(() => vi.restoreAllMocks());

type Row = { id: string; data: Record<string, unknown>; viewData?: Record<string, unknown> };

async function setup() {
  const id = await seedCustomers();
  const mk = (name: string) => call(views.POST, { method: "POST", params: { id }, json: { name, filter: and(), sorts: [] } });
  const a = (await mk("Campaign A")).data.id as string;
  const b = (await mk("Campaign B")).data.id as string;
  const rows = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records as Row[];
  const byName = Object.fromEntries(rows.map((r) => [r.data.full_name as string, r.id]));
  return { id, a, b, byName };
}

const addCol = (viewId: string, json: object) => call(viewColumns.POST, { method: "POST", params: { viewId }, json });
const put = (viewId: string, list: object[]) => call(cells.PUT, { method: "PUT", params: { viewId }, json: { cells: list } });
const read = async (id: string, json: object = {}) => (await call(query.POST, { method: "POST", params: { id }, json })).data;
const names = (rows: Row[]) => rows.map((r) => r.data.full_name);

describe("view columns", () => {
  it("adds a typed column to one view only: not to the database, other views, imports or templates", async () => {
    const { id, a, b } = await setup();
    const res = await addCol(a, { name: "Contacted?", type: "boolean" });
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ name: "Contacted?", key: "contacted", type: "boolean", viewId: a, required: false });

    const detail = (await call(database.GET, { params: { id } })).data;
    expect(detail.columns.map((c: { key: string }) => c.key)).not.toContain("contacted");
    const byId = Object.fromEntries(detail.views.map((v: { id: string; columns: { key: string }[] }) => [v.id, v.columns.map((c) => c.key)]));
    expect(byId[a]).toEqual(["contacted"]);
    expect(byId[b]).toEqual([]);
    expect((await call(view.GET, { params: { viewId: a } })).data.columns).toHaveLength(1);

    const tpl = await call(template.GET, { params: { id } });
    expect(tpl.text).not.toContain("Contacted");
    const imported = await call(importCsv.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm("Full name,Plan,Contacted?\nX,Pro,true\n") });
    expect(imported.data.ignored).toEqual(["Contacted?"]);
  });

  it("validates new columns: name clashes, required, select options and the per-view limit", async () => {
    const { a, b } = await setup();
    expect((await addCol(a, { name: "email", type: "text" })).status).toBe(400); // a database column's name
    expect((await addCol(a, { name: "Note", type: "text", required: true })).data.error).toMatch(/can't be required/);
    expect((await addCol(a, { name: "Stage", type: "select", options: [] })).status).toBe(400);
    expect((await addCol(a, { name: "Note", type: "text" })).status).toBe(201);
    expect((await addCol(a, { name: "NOTE", type: "text" })).status).toBe(400);
    expect((await addCol(b, { name: "Note", type: "text" })).status).toBe(201); // another view may use the same name

    for (let i = 1; i < MAX_VIEW_COLUMNS; i++) expect((await addCol(a, { name: `C${i}`, type: "text" })).status).toBe(201);
    const over = await addCol(a, { name: "One too many", type: "text" });
    expect(over.status).toBe(400);
    expect(over.data.error).toMatch(String(MAX_VIEW_COLUMNS));
  });

  it("keeps keys apart from database columns both ways", async () => {
    const { id, a } = await setup();
    // A view column named like a database key gets its own key.
    const vc = await addCol(a, { name: "Plan 2", type: "text" });
    expect(vc.data.key).toBe("plan_2");
    // A later database column can't take a view column's key or name.
    expect((await call(columns.POST, { method: "POST", params: { id }, json: { name: "plan 2", type: "text" } })).data.error).toMatch(
      /already exists in the view "Campaign A"/,
    );
    // A different name whose key would be the view column's gets a free key.
    const dbCol = await call(columns.POST, { method: "POST", params: { id }, json: { name: "Plan-2", type: "text" } });
    expect(dbCol.status).toBe(201);
    expect(dbCol.data.key).toBe("plan_2_2");
    // Renaming a database column to a view column's name is refused too.
    const city = (await call(database.GET, { params: { id } })).data.columns.find((c: { key: string }) => c.key === "city");
    expect((await call(column.PATCH, { method: "PATCH", params: { id, columnId: city.id }, json: { name: "Plan 2" } })).status).toBe(400);
  });

  it("sets values per view; they never show up in the database's rows or another view", async () => {
    const { id, a, b, byName } = await setup();
    await addCol(a, { name: "Stage", type: "select", options: ["New", "Called", "Won"] });
    await addCol(a, { name: "Score", type: "number" });
    await addCol(b, { name: "Stage", type: "text" });
    const res = await put(a, [
      { recordId: byName["An Nguyen"], columnKey: "stage", value: "called" },
      { recordId: byName["An Nguyen"], columnKey: "score", value: "42" },
      { recordId: byName["Chi Le"], columnKey: "stage", value: "Won" },
    ]);
    expect(res.status).toBe(200);
    expect(res.data.updated).toBe(3);

    const inA = (await read(id, { viewId: a })).records as Row[];
    const an = inA.find((r) => r.id === byName["An Nguyen"])!;
    expect(an.viewData).toEqual({ stage: "Called", score: 42 });
    expect(an.data).not.toHaveProperty("stage");
    expect(inA.find((r) => r.id === byName["Binh Tran"])!.viewData).toEqual({ stage: null, score: null });

    const inB = (await read(id, { viewId: b })).records as Row[];
    expect(inB.find((r) => r.id === byName["An Nguyen"])!.viewData).toEqual({ stage: null });
    const plain = (await read(id)).records as Row[];
    expect(plain.every((r) => r.viewData === undefined && !("stage" in r.data))).toBe(true);

    // Changing a value, then clearing it.
    await put(a, [{ recordId: byName["An Nguyen"], columnKey: "stage", value: "Won" }]);
    await put(a, [{ recordId: byName["An Nguyen"], columnKey: "score", value: "" }]);
    const again = ((await read(id, { viewId: a })).records as Row[]).find((r) => r.id === byName["An Nguyen"])!;
    expect(again.viewData).toEqual({ stage: "Won", score: null });
  });

  it("rejects bad cells all or nothing", async () => {
    const { id, a, b, byName } = await setup();
    await addCol(a, { name: "Score", type: "number" });
    const other = await seedCustomers();
    const otherRow = ((await read(other)).records as Row[])[0].id;

    const bad = await put(a, [
      { recordId: byName["An Nguyen"], columnKey: "score", value: "7" },
      { recordId: byName["Binh Tran"], columnKey: "score", value: "lots" },
    ]);
    expect(bad.status).toBe(400);
    expect(Object.values(bad.data.details.fields)).toEqual(['Score "lots" is not a number']);
    expect((await put(a, [{ recordId: byName["An Nguyen"], columnKey: "full_name", value: "X" }])).status).toBe(400); // database column
    expect((await put(b, [{ recordId: byName["An Nguyen"], columnKey: "score", value: "1" }])).status).toBe(400); // other view's column
    expect((await put(a, [{ recordId: otherRow, columnKey: "score", value: "1" }])).status).toBe(404); // other database's row
    expect((await put(a, [])).status).toBe(400);

    const rows = (await read(id, { viewId: a })).records as Row[];
    expect(rows.every((r) => r.viewData!.score === null)).toBe(true);
  });

  it("filters and sorts on view columns; unset cells count as empty", async () => {
    const { id, a, byName } = await setup();
    await addCol(a, { name: "Score", type: "number" });
    await addCol(a, { name: "Contacted", type: "boolean" });
    await put(a, [
      { recordId: byName["An Nguyen"], columnKey: "score", value: 5 },
      { recordId: byName["Chi Le"], columnKey: "score", value: 9 },
      { recordId: byName["Dung Pham"], columnKey: "score", value: 1 },
      { recordId: byName["Chi Le"], columnKey: "contacted", value: true },
    ]);
    const q = (filter: object, sorts: object[] = []) => read(id, { viewId: a, filter, sorts });
    expect(names((await q(and(cond("score", "gte", "5")))).records)).toEqual(["An Nguyen", "Chi Le"]);
    expect((await q(and(cond("score", "is_empty")))).total).toBe(2);
    expect(names((await q(and(cond("contacted", "is_true")))).records)).toEqual(["Chi Le"]);
    expect((await q(and(cond("contacted", "is_false")))).total).toBe(4);
    expect(names((await q(and(cond("score", "is_not_empty")), [{ columnKey: "score", direction: "desc" }])).records)).toEqual([
      "Chi Le",
      "An Nguyen",
      "Dung Pham",
    ]);
    // Without the view, the key is unknown.
    expect((await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("score", "gte", "5")) } })).status).toBe(400);
  });

  it("saves a view's filter and sorts on its own columns, and drops them when the column is deleted", async () => {
    const { id, a, b, byName } = await setup();
    const col = (await addCol(a, { name: "Score", type: "number" })).data;
    await put(a, [{ recordId: byName["An Nguyen"], columnKey: "score", value: 3 }]);
    const saved = await call(view.PATCH, {
      method: "PATCH",
      params: { viewId: a },
      json: { filter: and(cond("score", "is_not_empty"), cond("plan", "equals", "Pro")), sorts: [{ columnKey: "score", direction: "asc" }] },
    });
    expect(saved.status).toBe(200);
    // Another view can't use it.
    expect((await call(view.PATCH, { method: "PATCH", params: { viewId: b }, json: { filter: and(cond("score", "is_not_empty")) } })).status).toBe(400);

    const del = await call(viewColumn.DELETE, { method: "DELETE", params: { viewId: a, columnId: col.id } });
    expect(del.status).toBe(204);
    const after = (await call(view.GET, { params: { viewId: a } })).data;
    expect(after.columns).toEqual([]);
    expect(after.filter.children).toEqual([cond("plan", "equals", "Pro")]);
    expect(after.sorts).toEqual([]);
    const [[{ n }]] = (await db().execute(sql`SELECT COUNT(*) AS n FROM nf_view_cell_values`)) as unknown as [[{ n: number }]];
    expect(Number(n)).toBe(0);
    expect((await read(id, { viewId: a, filter: after.filter })).total).toBe(2);
  });

  it("renames, reorders and changes options, but never makes a view column required", async () => {
    const { a, b } = await setup();
    const stage = (await addCol(a, { name: "Stage", type: "select", options: ["New"] })).data;
    const note = (await addCol(a, { name: "Note", type: "text" })).data;
    const patch = (viewId: string, columnId: string, json: object) => call(viewColumn.PATCH, { method: "PATCH", params: { viewId, columnId }, json });
    expect((await patch(a, stage.id, { name: "Status", options: ["New", "Won", "Won"] })).data).toMatchObject({ name: "Status", key: "stage", options: ["New", "Won"] });
    expect((await patch(a, stage.id, { options: [] })).status).toBe(400);
    expect((await patch(a, stage.id, { required: true })).status).toBe(400);
    expect((await patch(a, stage.id, { name: "note" })).status).toBe(400);
    expect((await patch(a, stage.id, { name: "Email" })).status).toBe(400);
    await patch(a, stage.id, { position: 5 });
    expect((await call(view.GET, { params: { viewId: a } })).data.columns.map((c: { key: string }) => c.key)).toEqual(["note", "stage"]);
    // Ids of another view's columns are not found through this view.
    expect((await patch(b, note.id, { name: "X" })).status).toBe(404);
    expect((await call(viewColumn.DELETE, { method: "DELETE", params: { viewId: b, columnId: note.id } })).status).toBe(404);
  });

  it("deleting a view, a row or a database column cleans up after itself", async () => {
    const { id, a, byName } = await setup();
    await addCol(a, { name: "Score", type: "number" });
    await put(a, [
      { recordId: byName["An Nguyen"], columnKey: "score", value: 1 },
      { recordId: byName["Chi Le"], columnKey: "score", value: 2 },
    ]);
    const count = async (table: string) =>
      Number(((await db().execute(sql.raw(`SELECT COUNT(*) AS n FROM ${table}`))) as unknown as [[{ n: number }]])[0][0].n);
    expect(await count("nf_view_cell_values")).toBe(2);
    await call(record.DELETE, { method: "DELETE", params: { id, recordId: byName["An Nguyen"] } });
    expect(await count("nf_view_cell_values")).toBe(1);
    // Deleting a database column leaves view columns alone.
    const city = (await call(database.GET, { params: { id } })).data.columns.find((c: { key: string }) => c.key === "city");
    await call(column.DELETE, { method: "DELETE", params: { id, columnId: city.id } });
    expect(await count("nf_view_columns")).toBe(1);
    await call(view.DELETE, { method: "DELETE", params: { viewId: a } });
    expect(await count("nf_view_columns")).toBe(0);
    expect(await count("nf_view_cell_values")).toBe(0);
  });

  it("exports a view with its own columns, also with an edited filter", async () => {
    const { id, a, b, byName } = await setup();
    await addCol(a, { name: "Stage", type: "text" });
    await put(a, [{ recordId: byName["Chi Le"], columnKey: "stage", value: "Won" }]);
    const csv = await call(exportCsv.GET, { url: `/?viewId=${a}`, params: { id } });
    const lines = csv.text.replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe("Full name,Email,Phone,City,Plan,Lifetime value,Signed up,Subscribed,Stage");
    expect(lines.find((l) => l.startsWith("Chi Le"))).toMatch(/,Won$/);

    const filter = encodeURIComponent(JSON.stringify(and(cond("stage", "equals", "won"))));
    const edited = await call(exportCsv.GET, { url: `/?viewId=${a}&filter=${filter}`, params: { id } });
    expect(edited.text.trim().split(/\r?\n/)).toHaveLength(2);

    const other = await call(exportCsv.GET, { url: `/?viewId=${b}`, params: { id } });
    expect(other.text.split(/\r?\n/)[0]).not.toContain("Stage");
  });

  it("actions can send to a view column and use its values in placeholders", async () => {
    const { id, a, byName } = await setup();
    await addCol(a, { name: "Work email", type: "email" });
    await addCol(a, { name: "Offer", type: "text" });
    await put(a, [
      { recordId: byName["An Nguyen"], columnKey: "work_email", value: "an@work.co" },
      { recordId: byName["An Nguyen"], columnKey: "offer", value: "20% off" },
      { recordId: byName["Chi Le"], columnKey: "work_email", value: "chi@work.co" },
    ]);
    await call(view.PATCH, { method: "PATCH", params: { viewId: a }, json: { filter: and(cond("work_email", "is_not_empty")) } });
    const send = vi.spyOn(mockProvider, "send");
    const res = await call(actions.POST, {
      method: "POST",
      params: { viewId: a },
      json: { channel: "email", recipientKey: "work_email", subject: "Hi {{full_name}}", body: "Offer: {{offer}}" },
    });
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ total: 2, sent: 2 });
    expect(send).toHaveBeenCalledWith({ channel: "email", to: "an@work.co", subject: "Hi An Nguyen", body: "Offer: 20% off" });
    expect(send).toHaveBeenCalledWith({ channel: "email", to: "chi@work.co", subject: "Hi Chi Le", body: "Offer: " });

    // Another view knows neither the recipient nor the placeholder.
    const b = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Other", filter: and(), sorts: [] } })).data.id;
    expect((await call(actions.POST, { method: "POST", params: { viewId: b }, json: { channel: "email", recipientKey: "work_email", subject: "x", body: "y" } })).status).toBe(400);
    const placeholder = await call(actions.POST, { method: "POST", params: { viewId: b }, json: { channel: "email", recipientKey: "email", subject: "x", body: "{{offer}}" } });
    expect(placeholder.data.error).toMatch(/\{\{offer\}\}/);
  });

  it("another workspace can't read or use a view's columns, even through its own database", async () => {
    const { a } = await setup();
    await addCol(a, { name: "Secret", type: "text" });
    const intruder = await createUser("intruder@example.com");
    const theirs = await seedCustomers({ workspaceId: intruder.workspaceId });
    const res = await call(query.POST, { method: "POST", params: { id: theirs }, json: { viewId: a }, cookie: intruder.cookie });
    expect(res.status).toBe(404);
    expect((await call(exportCsv.GET, { url: `/?viewId=${a}`, params: { id: theirs }, cookie: intruder.cookie })).status).toBe(400);
  });
});
