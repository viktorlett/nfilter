import { describe, expect, it } from "vitest";
import { uuidSql } from "@/lib/uuid-sql";
import { MISSING_ID } from "../helpers/ids";
import { sql } from "drizzle-orm";
import * as databases from "@/app/api/databases/route";
import * as database from "@/app/api/databases/[id]/route";
import * as column from "@/app/api/databases/[id]/columns/[columnId]/route";
import * as columnIndex from "@/app/api/databases/[id]/columns/[columnId]/index/route";
import * as importRoute from "@/app/api/databases/[id]/import/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import { db } from "@/lib/db";
import { createDatabase, insertRecords } from "@/lib/repo";
import { runPendingJobs } from "@/lib/worker";
import type { Column, RecordData } from "@/lib/types";
import { createUser, testUser } from "../helpers/auth";
import { and, call, cond, csvForm } from "../helpers/http";

type Row = { id: string; data: RecordData };

/** A database like a fresh CSV import: every column is text. */
async function seedText(rows: RecordData[] = ROWS, opts: { required?: boolean } = {}) {
  const id = await createDatabase(testUser().workspaceId, {
    name: "Leads",
    columns: ["Name", "Age", "Email", "Phone", "Joined", "Plan", "Vip"].map((name) => ({ name, type: "text", required: !!opts.required && name === "Age", options: [] })),
  });
  await insertRecords(id, rows);
  return id;
}

const ROWS: RecordData[] = [
  { name: "An", age: "42", email: "An@Example.com", phone: "+84 912 345 678", joined: "2025-01-10", plan: "Pro", vip: "yes" },
  { name: "Binh", age: "7", email: "binh@example.com", phone: "0901234567", joined: "2024-06-01", plan: "free", vip: "no" },
  { name: "Chi", age: null, email: null, phone: null, joined: null, plan: "Pro", vip: null },
];

const columnsOf = async (id: string) => (await call(database.GET, { params: { id } })).data.columns as Column[];
const colId = async (id: string, key: string) => (await columnsOf(id)).find((c) => c.key === key)!.id;
const rowsOf = async (id: string) => ((await call(query.POST, { method: "POST", params: { id }, json: { pageSize: 50 } })).data.records as Row[]).map((r) => r.data);
const retype = async (id: string, key: string, json: object, url = "/") =>
  call(column.PATCH, { method: "PATCH", url, params: { id, columnId: await colId(id, key) }, json });

describe("PATCH /api/databases/:id/columns/:columnId with a type", () => {
  it("changes text to number and rewrites the values as numbers", async () => {
    const id = await seedText();
    const res = await retype(id, "age", { type: "number" });
    expect(res.status).toBe(200);
    expect(res.data.retype).toMatchObject({ from: "text", to: "number", rows: 3, changed: 2, problemCount: 0, problems: [], cleared: 0, dryRun: false });
    expect((await columnsOf(id)).find((c) => c.key === "age")!.type).toBe("number");
    expect((await rowsOf(id)).map((r) => r.age)).toEqual([42, 7, null]);
    // Number filters work on the new type.
    const gt = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("age", "gt", "10")) } });
    expect(gt.data.total).toBe(1);
  });

  it.each([
    ["email", "email", ["an@example.com", "binh@example.com", null]],
    ["phone", "phone", ["+84912345678", "0901234567", null]],
    ["joined", "date", ["2025-01-10", "2024-06-01", null]],
    ["vip", "boolean", [true, false, false]],
  ])("changes %s to %s", async (key, type, values) => {
    const id = await seedText();
    expect((await retype(id, key, { type })).status).toBe(200);
    expect((await rowsOf(id)).map((r) => r[key])).toEqual(values);
  });

  it("changes back to text", async () => {
    const id = await seedText();
    await retype(id, "age", { type: "number" });
    await retype(id, "vip", { type: "boolean" });
    expect((await retype(id, "age", { type: "text" })).status).toBe(200);
    expect((await retype(id, "vip", { type: "text" })).status).toBe(200);
    expect((await rowsOf(id)).map((r) => [r.age, r.vip])).toEqual([["42", "true"], ["7", "false"], [null, "false"]]);
  });

  it("makes select options from the values when none are given", async () => {
    const id = await seedText();
    const res = await retype(id, "plan", { type: "select" });
    expect(res.status).toBe(200);
    expect(res.data.retype.options).toEqual(["Pro", "free"]);
    expect((await columnsOf(id)).find((c) => c.key === "plan")!.options).toEqual(["Pro", "free"]);
  });

  it("uses the given select options and matches values to them", async () => {
    const id = await seedText();
    expect((await retype(id, "plan", { type: "select", options: ["Free", "Pro", "Enterprise"] })).status).toBe(200);
    expect((await rowsOf(id)).map((r) => r.plan)).toEqual(["Pro", "Free", "Pro"]);
  });

  it("refuses (422) when values don't fit, listing them, and changes nothing", async () => {
    const id = await seedText([...ROWS, { name: "Dung", age: "forty" }]);
    const before = await rowsOf(id);
    const res = await retype(id, "age", { type: "number" });
    expect(res.status).toBe(422);
    expect(res.data.error).toBe('1 row has a value that can\'t be number: "forty" is not a number');
    expect(res.data.details).toMatchObject({ problemCount: 1, problems: [{ value: "forty", error: '"forty" is not a number' }] });
    expect((await columnsOf(id)).find((c) => c.key === "age")!.type).toBe("text");
    expect(await rowsOf(id)).toEqual(before);
  });

  it("previews with dryRun=1, problems included, and changes nothing", async () => {
    const id = await seedText([...ROWS, { name: "Dung", age: "forty" }]);
    const before = await rowsOf(id);
    const res = await retype(id, "age", { type: "number" }, "/?dryRun=1");
    expect(res.status).toBe(200);
    expect(res.data.retype).toMatchObject({ dryRun: true, rows: 4, changed: 2, problemCount: 1 });
    expect((await columnsOf(id)).find((c) => c.key === "age")!.type).toBe("text");
    expect(await rowsOf(id)).toEqual(before);
  });

  it('empties the values that don\'t fit with invalidValues "clear"', async () => {
    const id = await seedText([...ROWS, { name: "Dung", age: "forty" }]);
    const res = await retype(id, "age", { type: "number", invalidValues: "clear" });
    expect(res.status).toBe(200);
    expect(res.data.retype).toMatchObject({ changed: 2, problemCount: 1, cleared: 1 });
    expect((await rowsOf(id)).map((r) => r.age)).toEqual([42, 7, null, null]);
  });

  it("won't empty values of a required column", async () => {
    const id = await seedText([{ name: "An", age: "forty" }], { required: true });
    const res = await retype(id, "age", { type: "number", invalidValues: "clear" });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/required/);
    expect((await rowsOf(id))[0].age).toBe("forty");
  });

  it("removes saved view conditions that no longer fit, and the view still works", async () => {
    const id = await seedText();
    const mk = (name: string, filter: object) => call(views.POST, { method: "POST", params: { id }, json: { name, filter, sorts: [{ columnKey: "age", direction: "asc" }] } });
    const v = (await mk("Young", and(cond("age", "starts_with", "4"), cond("name", "contains", "a")))).data.id as string;
    const step = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Step", fromViewId: v, filter: and(), sorts: [] } })).data.id as string;

    const res = await retype(id, "age", { type: "number" });
    expect(res.data.retype).toMatchObject({ viewsChanged: 2, conditionsRemoved: 2 });
    const saved = (await call(view.GET, { params: { viewId: v } })).data;
    expect(saved.filter).toEqual(and(cond("name", "contains", "a")));
    expect(saved.sorts).toEqual([{ columnKey: "age", direction: "asc" }]);
    const child = (await call(view.GET, { params: { viewId: step } })).data;
    expect(JSON.stringify(child.parentFilter)).not.toContain("starts_with");
    for (const viewId of [v, step]) {
      const f = (await call(view.GET, { params: { viewId } })).data.filter;
      expect((await call(query.POST, { method: "POST", params: { id }, json: { viewId, filter: f } })).status).toBe(200);
    }
  });

  it("rebuilds the index for the new type", async () => {
    const id = await seedText();
    await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: await colId(id, "age") } });
    await runPendingJobs();
    expect((await columnsOf(id)).find((c) => c.key === "age")!.indexStatus).toBe("ready");
    const res = await retype(id, "age", { type: "number" });
    expect(res.data.retype.indexStatus).toBe("building");
    await runPendingJobs();
    expect((await columnsOf(id)).find((c) => c.key === "age")!.indexStatus).toBe("ready");
    const rows = (await db().execute(sql`SELECT num FROM record_index WHERE column_id = ${uuidSql(await colId(id, "age"))} ORDER BY record_id`)) as unknown as [{ num: string | null }[]];
    expect(rows[0].map((r) => (r.num === null ? null : Number(r.num)))).toEqual([42, 7, null]);
    const gt = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("age", "gte", "7")) } });
    expect(gt.data.total).toBe(2);
  });

  it("keeps an unindexed column unindexed", async () => {
    const id = await seedText();
    const res = await retype(id, "age", { type: "number" });
    expect(res.data.retype.indexStatus).toBe("none");
    expect(await runPendingJobs()).toBe(0);
  });

  it("turns the index off for a type that can't be indexed", async () => {
    const id = await seedText();
    await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: await colId(id, "vip") } });
    await runPendingJobs();
    const res = await retype(id, "vip", { type: "boolean" });
    expect(res.data.retype.indexStatus).toBe("none");
    expect((await columnsOf(id)).find((c) => c.key === "vip")!.indexStatus).toBe("none");
    expect(Number(((await db().execute(sql`SELECT COUNT(*) AS n FROM record_index WHERE column_id = ${uuidSql(await colId(id, "vip"))}`)) as unknown as [[{ n: number }]])[0][0].n)).toBe(0);
  });

  it("changes the name in the same request", async () => {
    const id = await seedText();
    expect((await retype(id, "age", { type: "number", name: "Age (years)" })).status).toBe(200);
    expect((await columnsOf(id)).find((c) => c.key === "age")).toMatchObject({ name: "Age (years)", type: "number" });
  });

  it("does nothing for the same type", async () => {
    const id = await seedText();
    const res = await retype(id, "age", { type: "text" });
    expect(res.status).toBe(200);
    expect(res.data.retype).toMatchObject({ changed: 0, problemCount: 0 });
  });

  it("answers 400 for an unknown type, 404 for a missing column and 404 for another workspace", async () => {
    const id = await seedText();
    expect((await retype(id, "age", { type: "money" })).status).toBe(400);
    expect((await call(column.PATCH, { method: "PATCH", params: { id, columnId: MISSING_ID }, json: { type: "number" } })).status).toBe(404);
    const other = await createUser("other@example.com");
    const res = await call(column.PATCH, { method: "PATCH", params: { id, columnId: await colId(id, "age") }, json: { type: "number" }, cookie: other.cookie });
    expect(res.status).toBe(404);
    expect((await columnsOf(id)).find((c) => c.key === "age")!.type).toBe("text");
  });
});

describe("importing into a database without columns", () => {
  const CSV = "Name,Age,Email,email,\nAn,42,an@example.com,a2@example.com,x\nBinh,,binh@example.com,,\n";
  const empty = async () => (await call(databases.POST, { method: "POST", json: { name: "Fresh" } })).data.id as string;

  it("previews the header columns on a dry run without making them", async () => {
    const id = await empty();
    const res = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm(CSV) });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, totalRows: 2, newColumns: ["Name", "Age", "Email", "email 2", "Column 5"], ignored: [] });
    expect(res.data.preview[0]).toEqual({ name: "An", age: "42", email: "an@example.com", email_2: "a2@example.com", column_5: "x" });
    expect(await columnsOf(id)).toEqual([]);
  });

  it("makes one text column per header, imports the rows, and the types can be changed later", async () => {
    const id = await empty();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(CSV) });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inserted: 2, newColumns: ["Name", "Age", "Email", "email 2", "Column 5"] });
    const cols = await columnsOf(id);
    expect(cols.map((c) => [c.name, c.key, c.type, c.required, c.position])).toEqual([
      ["Name", "name", "text", false, 0],
      ["Age", "age", "text", false, 1],
      ["Email", "email", "text", false, 2],
      ["email 2", "email_2", "text", false, 3],
      ["Column 5", "column_5", "text", false, 4],
    ]);
    expect(await rowsOf(id)).toEqual([
      { name: "An", age: "42", email: "an@example.com", email_2: "a2@example.com", column_5: "x" },
      { name: "Binh", age: null, email: "binh@example.com", email_2: null, column_5: null },
    ]);

    expect((await retype(id, "age", { type: "number" })).status).toBe(200);
    expect((await retype(id, "email", { type: "email" })).status).toBe(200);
    expect((await rowsOf(id)).map((r) => r.age)).toEqual([42, null]);

    // The next import matches headers to the columns by name, as usual.
    const next = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("Name,Age\nChi,30\n") });
    expect(next.data).toMatchObject({ ok: true, inserted: 1 });
    expect(next.data.newColumns).toBeUndefined();
    expect((await columnsOf(id)).length).toBe(5);
  });

  it("makes no columns when the import is refused", async () => {
    const id = await empty();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("Name,Age\nAn\n") });
    expect(res.status).toBe(422);
    expect(await columnsOf(id)).toEqual([]);
  });

  it("refuses an empty file", async () => {
    const id = await empty();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("") });
    expect(res.status).toBe(422);
    expect(await columnsOf(id)).toEqual([]);
  });
});
