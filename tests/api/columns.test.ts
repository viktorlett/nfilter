import { describe, expect, it } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as columns from "@/app/api/databases/[id]/columns/route";
import * as column from "@/app/api/databases/[id]/columns/[columnId]/route";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import { and, call, cond } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

const getColumns = async (id: string) => (await call(database.GET, { params: { id } })).data.columns;

describe("POST /api/databases/:id/columns", () => {
  it("adds a column at the end", async () => {
    const id = await seedCustomers();
    const res = await call(columns.POST, { method: "POST", params: { id }, json: { name: "Notes", type: "text" } });
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ key: "notes", type: "text", position: 8 });
  });

  it("gives a unique key when names slugify the same", async () => {
    const id = await seedCustomers();
    const res = await call(columns.POST, { method: "POST", params: { id }, json: { name: "Full-name", type: "text" } });
    expect(res.data.key).toBe("full_name_2");
  });

  it("rejects duplicate names and required columns on a database with rows", async () => {
    const id = await seedCustomers();
    const dup = await call(columns.POST, { method: "POST", params: { id }, json: { name: "email", type: "text" } });
    expect(dup.status).toBe(400);
    const req = await call(columns.POST, { method: "POST", params: { id }, json: { name: "Must", type: "text", required: true } });
    expect(req.status).toBe(400);
    expect(req.data.error).toMatch(/can't be required/);
  });
});

describe("PATCH/DELETE /api/databases/:id/columns/:columnId", () => {
  it("renames, reorders and edits select options", async () => {
    const id = await seedCustomers();
    const [name, , , city] = await getColumns(id);
    await call(column.PATCH, { method: "PATCH", params: { id, columnId: name.id }, json: { name: "Customer", position: 20 } });
    await call(column.PATCH, { method: "PATCH", params: { id, columnId: city.id }, json: { options: ["Hanoi", "Hue"] } });
    const cols = await getColumns(id);
    expect(cols.at(-1)).toMatchObject({ name: "Customer", key: "full_name" });
    expect(cols.find((c: { key: string }) => c.key === "city").options).toEqual(["Hanoi", "Hue"]);
  });

  it("only makes a column required when no row is empty", async () => {
    const id = await seedCustomers();
    const cols = await getColumns(id);
    const email = cols.find((c: { key: string }) => c.key === "email");
    const res = await call(column.PATCH, { method: "PATCH", params: { id, columnId: email.id }, json: { required: true } });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/1 row\(s\) have no value/);
  });

  it("deletes a column, its values, and references to it in saved views", async () => {
    const id = await seedCustomers();
    const cols = await getColumns(id);
    const city = cols.find((c: { key: string }) => c.key === "city");
    const v = await call(views.POST, {
      method: "POST",
      params: { id },
      json: { name: "V", filter: and(cond("city", "equals", "Hanoi"), cond("plan", "equals", "Pro")), sorts: [{ columnKey: "city", direction: "asc" }] },
    });
    expect((await call(column.DELETE, { method: "DELETE", params: { id, columnId: city.id } })).status).toBe(204);

    const saved = await call(view.GET, { params: { viewId: v.data.id } });
    expect(saved.data.filter.children).toEqual([cond("plan", "equals", "Pro")]);
    expect(saved.data.sorts).toEqual([]);
    const rows = await call(query.POST, { method: "POST", params: { id }, json: {} });
    expect(rows.data.records.every((r: { data: object }) => !("city" in r.data))).toBe(true);
  });

  it("returns 404 for a column of another database", async () => {
    const id = await seedCustomers();
    const res = await call(column.DELETE, { method: "DELETE", params: { id, columnId: MISSING_ID } });
    expect(res.status).toBe(404);
  });
});
