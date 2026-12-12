import { describe, expect, it } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as databases from "@/app/api/databases/route";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import { call } from "../helpers/http";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";

describe("GET/POST /api/databases", () => {
  it("lists databases with row and view counts", async () => {
    await seedCustomers();
    const res = await call(databases.GET);
    expect(res.status).toBe(200);
    expect(res.data).toEqual([expect.objectContaining({ name: "Customers", recordCount: 5, viewCount: 0 })]);
  });

  it("counts rows and views per database when there are several", async () => {
    const a = await seedCustomers();
    const b = await call(databases.POST, { method: "POST", json: { name: "Empty", columns: [{ name: "A", type: "text" }] } });
    await call(views.POST, { method: "POST", params: { id: a }, json: { name: "V1", filter: { type: "group", conjunction: "and", children: [] }, sorts: [] } });
    const res = await call(databases.GET);
    const byName = Object.fromEntries(res.data.map((d: { name: string }) => [d.name, d]));
    expect(byName.Customers).toMatchObject({ id: a, recordCount: 5, viewCount: 1 });
    expect(byName.Empty).toMatchObject({ id: b.data.id, recordCount: 0, viewCount: 0 });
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

  it.each([[{ name: "Empty", columns: [] }], [{ name: "Empty" }]])("creates a database without columns %#", async (json) => {
    const res = await call(databases.POST, { method: "POST", json });
    expect(res.status).toBe(201);
    const detail = await call(database.GET, { params: { id: res.data.id } });
    expect(detail.data).toMatchObject({ name: "Empty", columns: [] });
  });

  it.each([
    [{ name: "", columns: [{ name: "A", type: "text" }] }, /Name is required/],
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
  describe("PATCH (rename)", () => {
    it("renames, and the new name shows in the database and in the list", async () => {
      const id = await seedCustomers();
      const res = await call(database.PATCH, { method: "PATCH", params: { id }, json: { name: "  Clients  " } });
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({ id, name: "Clients", description: "test" });
      expect((await call(database.GET, { params: { id } })).data.name).toBe("Clients");
      expect((await call(databases.GET)).data.map((d: { name: string }) => d.name)).toEqual(["Clients"]);
    });

    it("changes only the fields sent", async () => {
      const id = await seedCustomers();
      const res = await call(database.PATCH, { method: "PATCH", params: { id }, json: { description: "Paying customers" } });
      expect(res.data).toMatchObject({ name: "Customers", description: "Paying customers" });
    });

    it("clears the description with null or a blank string", async () => {
      const id = await seedCustomers();
      for (const description of [null, "   "]) {
        await call(database.PATCH, { method: "PATCH", params: { id }, json: { description: "x" } });
        const res = await call(database.PATCH, { method: "PATCH", params: { id }, json: { description } });
        expect(res.status).toBe(200);
        expect(res.data.description).toBeNull();
      }
    });

    it.each([
      [{ name: "" }, /Name is required/],
      [{ name: "   " }, /Name is required/],
      [{ name: "x".repeat(192) }, /at most 191/],
      [{ description: "d".repeat(5001) }, /at most 5000/],
    ])("rejects %#", async (json, message) => {
      const id = await seedCustomers();
      const res = await call(database.PATCH, { method: "PATCH", params: { id }, json });
      expect(res.status).toBe(400);
      expect(res.data.error).toMatch(message);
      expect((await call(database.GET, { params: { id } })).data.name).toBe("Customers");
    });

    it("answers 404 for a missing database or one in another workspace, and changes nothing", async () => {
      const id = await seedCustomers();
      expect((await call(database.PATCH, { method: "PATCH", params: { id: MISSING_ID }, json: { name: "X" } })).status).toBe(404);
      const other = await createUser("other@example.com");
      const res = await call(database.PATCH, { method: "PATCH", params: { id }, json: { name: "Hacked" }, cookie: other.cookie });
      expect(res.status).toBe(404);
      expect((await call(database.GET, { params: { id } })).data.name).toBe("Customers");
    });
  });

  it("returns 404 for a missing database and 400 for a bad id", async () => {
    expect((await call(database.GET, { params: { id: MISSING_ID } })).status).toBe(404);
    expect((await call(database.GET, { params: { id: "abc" } })).status).toBe(400);
  });

  it("renames and deletes a database", async () => {
    const id = await seedCustomers();
    const patched = await call(database.PATCH, { method: "PATCH", params: { id }, json: { name: "Clients", description: null } });
    expect(patched.status).toBe(200);
    expect(patched.data).toMatchObject({ name: "Clients", description: null });

    const deleted = await call(database.DELETE, { method: "DELETE", params: { id } });
    expect(deleted.status).toBe(200);
    expect(deleted.data.deleted).toMatchObject({ records: 5, columns: 8, views: 0 });
    expect((await call(database.GET, { params: { id } })).status).toBe(404);
    expect((await call(database.DELETE, { method: "DELETE", params: { id } })).status).toBe(404);
  });
});
