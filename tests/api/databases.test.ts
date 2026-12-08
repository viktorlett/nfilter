import { describe, expect, it } from "vitest";
import * as databases from "@/app/api/databases/route";
import * as database from "@/app/api/databases/[id]/route";
import { call } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

describe("GET/POST /api/databases", () => {
  it("lists databases with row and view counts", async () => {
    await seedCustomers();
    const res = await call(databases.GET);
    expect(res.status).toBe(200);
    expect(res.data).toEqual([expect.objectContaining({ name: "Customers", recordCount: 5, viewCount: 0 })]);
  });

  it("creates a database with typed columns and generated keys", async () => {
    const res = await call(databases.POST, {
      method: "POST",
      json: {
        name: "Leads",
        columns: [
          { name: "Name", type: "text", required: true },
          { name: "1st contact", type: "date" },
          { name: "Zalo / Phone", type: "phone" },
          { name: "Stage", type: "select", options: ["New", "Won", "New"] },
        ],
      },
    });
    expect(res.status).toBe(201);
    const detail = await call(database.GET, { params: { id: res.data.id } });
    expect(detail.data.columns.map((c: { key: string }) => c.key)).toEqual(["name", "c_1st_contact", "zalo_phone", "stage"]);
    expect(detail.data.columns[3].options).toEqual(["New", "Won"]);
    expect(detail.data.columns[0].required).toBe(true);
  });

  it.each([
    [{ name: "", columns: [{ name: "A", type: "text" }] }, /Name is required/],
    [{ name: "X", columns: [] }, /at least one column/],
    [{ name: "X", columns: [{ name: "S", type: "select", options: [] }] }, /at least one option/],
    [{ name: "X", columns: [{ name: "A", type: "money" }] }, /type/],
    [{ name: "X", columns: [{ name: "Name", type: "text" }, { name: "name", type: "text" }] }, /used twice/],
  ])("rejects invalid input %#", async (json, message) => {
    const res = await call(databases.POST, { method: "POST", json });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(message);
  });

  it("rejects a body that is not JSON", async () => {
    const res = await call(databases.POST, { method: "POST", body: "nope" });
    expect(res.status).toBe(400);
    expect(res.data.error).toBe("Body must be JSON");
  });
});

describe("/api/databases/:id", () => {
  it("returns 404 for a missing database and 400 for a bad id", async () => {
    expect((await call(database.GET, { params: { id: 999 } })).status).toBe(404);
    expect((await call(database.GET, { params: { id: "abc" } })).status).toBe(400);
  });

  it("renames and deletes a database", async () => {
    const id = await seedCustomers();
    const patched = await call(database.PATCH, { method: "PATCH", params: { id }, json: { name: "Clients", description: null } });
    expect(patched.status).toBe(200);
    expect(patched.data).toMatchObject({ name: "Clients", description: null });

    expect((await call(database.DELETE, { method: "DELETE", params: { id } })).status).toBe(204);
    expect((await call(database.GET, { params: { id } })).status).toBe(404);
    expect((await call(database.DELETE, { method: "DELETE", params: { id } })).status).toBe(404);
  });
});
