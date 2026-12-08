import { describe, expect, it } from "vitest";
import * as importRoute from "@/app/api/databases/[id]/import/route";
import * as exportRoute from "@/app/api/databases/[id]/export/route";
import * as template from "@/app/api/databases/[id]/template/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as views from "@/app/api/databases/[id]/views/route";
import { and, call, cond, csvForm } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

const total = async (id: number) => (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.total;
const lines = (csv: string) => csv.replace(/^﻿/, "").trim().split(/\r?\n/);

describe("POST /api/databases/:id/import", () => {
  const VALID = "Full name,Email,Phone,City,Plan,Lifetime value,Signed up,Subscribed\nLan Pham,lan@example.com,+84 912 345 678,Hanoi,Pro,1520.50,2025-03-14,yes\nMai Do,,0901234567,Da Nang,Free,0,2026-01-20,no\n";

  it("checks a valid file without importing on dryRun", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm(VALID) });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true, inserted: 0, totalRows: 2, issues: [] });
    expect(await total(id)).toBe(5);
  });

  it("imports a valid file with normalized values", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(VALID) });
    expect(res.data.inserted).toBe(2);
    const lan = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("full_name", "equals", "Lan Pham")) } });
    expect(lan.data.records[0].data).toEqual({
      full_name: "Lan Pham", email: "lan@example.com", phone: "+84912345678", city: "Hanoi",
      plan: "Pro", lifetime_value: 1520.5, signed_up: "2025-03-14", subscribed: true,
    });
  });

  it("rejects a file that doesn't match the definition and imports nothing", async () => {
    const id = await seedCustomers();
    const bad = "Full name,Email,Plan,Nickname\n,not-an-email,Gold,x\n";
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(bad) });
    expect(res.status).toBe(422);
    expect(res.data.ok).toBe(false);
    expect(res.data.issues).toContainEqual(expect.objectContaining({ row: 1, column: "Nickname" }));
    expect(await total(id)).toBe(5);
  });

  it("requires a file upload", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: new FormData() });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/Upload a CSV/);
  });
});

describe("GET /api/databases/:id/template", () => {
  it("returns a CSV with the column names as headers", async () => {
    const id = await seedCustomers();
    const res = await call(template.GET, { params: { id } });
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    expect(res.headers.get("content-disposition")).toContain('filename="Customers-template.csv"');
    expect(lines(res.text)[0]).toBe("Full name,Email,Phone,City,Plan,Lifetime value,Signed up,Subscribed");
  });
});

describe("GET /api/databases/:id/export", () => {
  it("exports every row with a BOM and header", async () => {
    const id = await seedCustomers();
    const res = await call(exportRoute.GET, { params: { id } });
    expect(res.text.startsWith("﻿Full name,")).toBe(true);
    expect(lines(res.text)).toHaveLength(6);
  });

  it("exports a saved view in its sort order", async () => {
    const id = await seedCustomers();
    const v = await call(views.POST, {
      method: "POST",
      params: { id },
      json: { name: "Paid", filter: and(cond("plan", "is_any_of", ["Pro", "Enterprise"])), sorts: [{ columnKey: "full_name", direction: "desc" }] },
    });
    const res = await call(exportRoute.GET, { url: `/?viewId=${v.data.id}`, params: { id } });
    expect(res.headers.get("content-disposition")).toContain('filename="Customers - Paid.csv"');
    expect(lines(res.text).slice(1).map((l) => l.split(",")[0])).toEqual(["Giang 100%_off", "Dung Pham", "Chi Le", "An Nguyen"]);
  });

  it("exports an unsaved filter passed in the query string", async () => {
    const id = await seedCustomers();
    const filter = encodeURIComponent(JSON.stringify(and(cond("subscribed", "is_false"))));
    const res = await call(exportRoute.GET, { url: `/?filter=${filter}`, params: { id } });
    expect(lines(res.text)).toHaveLength(3);
  });

  it("exports just the header when nothing matches", async () => {
    const id = await seedCustomers();
    const filter = encodeURIComponent(JSON.stringify(and(cond("full_name", "equals", "nobody"))));
    const res = await call(exportRoute.GET, { url: `/?filter=${filter}`, params: { id } });
    expect(lines(res.text)).toHaveLength(1);
  });

  it("rejects malformed filters and views of other databases", async () => {
    const id = await seedCustomers();
    expect((await call(exportRoute.GET, { url: "/?filter=%7Bbad", params: { id } })).status).toBe(400);
    const other = await seedCustomers();
    const v = await call(views.POST, { method: "POST", params: { id: other }, json: { name: "X", filter: and(), sorts: [] } });
    expect((await call(exportRoute.GET, { url: `/?viewId=${v.data.id}`, params: { id } })).status).toBe(400);
  });
});
