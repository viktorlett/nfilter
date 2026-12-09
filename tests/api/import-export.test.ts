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
    expect(res.data).toMatchObject({ ok: true, inserted: 0, totalRows: 2, issues: [], ignored: [] });
    expect(res.data.columns).toContainEqual({ key: "lifetime_value", name: "Lifetime value", header: "Lifetime value" });
    // The preview holds the rows as they would be stored (parsed and normalized).
    expect(res.data.preview).toEqual([
      { full_name: "Lan Pham", email: "lan@example.com", phone: "+84912345678", city: "Hanoi", plan: "Pro", lifetime_value: 1520.5, signed_up: "2025-03-14", subscribed: true },
      { full_name: "Mai Do", email: null, phone: "0901234567", city: "Da Nang", plan: "Free", lifetime_value: 0, signed_up: "2026-01-20", subscribed: false },
    ]);
    expect(await total(id)).toBe(5);
  });

  it("matches reordered headers whatever their case, accents and separators, and ignores extra columns", async () => {
    const id = await seedCustomers();
    const csv = "SUBSCRIBED,Nickname,signed-up,lifetime_value,plan,CÍTY,phone,E-Mail,full name\nyes,Lanny,2025-03-14,1520.50,Pro,Hanoi,0912345678,lan@example.com,Lan Pham\n";
    const dry = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm(csv) });
    expect(dry.status).toBe(200);
    expect(dry.data.ignored).toEqual(["Nickname"]);
    expect(dry.data.columns).toEqual(
      expect.arrayContaining([
        { key: "full_name", name: "Full name", header: "full name" },
        { key: "city", name: "City", header: "CÍTY" },
        { key: "signed_up", name: "Signed up", header: "signed-up" },
      ]),
    );
    expect(await total(id)).toBe(5);

    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(csv) });
    expect(res.data).toMatchObject({ ok: true, inserted: 1, ignored: ["Nickname"] });
    const lan = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("full_name", "equals", "Lan Pham")) } });
    expect(lan.data.records[0].data).toEqual({
      full_name: "Lan Pham", email: "lan@example.com", phone: "0912345678", city: "Hanoi",
      plan: "Pro", lifetime_value: 1520.5, signed_up: "2025-03-14", subscribed: true,
    });
  });

  it("previews at most 10 rows, and only on a valid dry run", async () => {
    const id = await seedCustomers();
    const many = "Full name,Plan\n" + Array.from({ length: 25 }, (_, i) => `P${i},Free`).join("\n");
    const dry = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm(many) });
    expect(dry.data.totalRows).toBe(25);
    expect(dry.data.preview.map((r: { full_name: string }) => r.full_name)).toEqual(Array.from({ length: 10 }, (_, i) => `P${i}`));
    const bad = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1", params: { id }, body: csvForm("Full name,Plan\nA,Gold\n") });
    expect(bad.status).toBe(422);
    expect(bad.data.preview).toBeUndefined();
    const real = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(many) });
    expect(real.data).toMatchObject({ ok: true, inserted: 25 });
    expect(real.data.preview).toBeUndefined();
  });

  it("fills missing optional columns with empty values", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("full_name,PLAN\nOnly Name,Free\n") });
    expect(res.data).toMatchObject({ ok: true, inserted: 1 });
    const row = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("full_name", "equals", "Only Name")) } });
    expect(row.data.records[0].data).toMatchObject({ email: null, city: null, subscribed: false });
  });

  it("names missing required columns and imports nothing", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("Email,City\na@b.co,Hanoi\n") });
    expect(res.status).toBe(422);
    expect(res.data.issues).toEqual([
      { row: 1, column: "Full name, Plan", message: 'Required columns missing from the file: "Full name", "Plan"' },
    ]);
    expect(await total(id)).toBe(5);
  });

  it("reports headers that match the same column instead of guessing", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm("Full name,Plan,FULL_NAME\nA,Pro,B\n") });
    expect(res.status).toBe(422);
    expect(res.data.issues).toEqual([
      { row: 1, column: "Full name", message: 'Headers "Full name", "FULL_NAME" all match column "Full name". Keep only one' },
    ]);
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
    expect(res.data.ignored).toEqual(["Nickname"]);
    expect(res.data.issues.map((i: { column: string }) => i.column)).toEqual(["Full name", "Email", "Plan"]);
    expect(await total(id)).toBe(5);
  });

  it("requires a file upload", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: new FormData() });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/Upload a CSV/);
  });
});

describe("POST /api/databases/:id/import?skipInvalid=1", () => {
  // Lines: 1 header, 2 valid, 3 bad email, 4 blank (ignored), 5 valid, 6 missing required name + bad plan, 7 valid
  const MIXED = "Full name,Email,Plan\nAn Mixed,an@x.co,Pro\nBinh Mixed,not-an-email,Free\n\nChi Mixed,chi@x.co,Free\n,d@x.co,Gold\nDung Mixed,,Enterprise\n";
  const mixedCount = async (id: number) =>
    (await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("full_name", "contains", "Mixed")) } })).data.total;

  it("strict mode still refuses a file with any bad row, but says how many rows are fine", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", params: { id }, body: csvForm(MIXED) });
    expect(res.status).toBe(422);
    expect(res.data).toMatchObject({ ok: false, fileOk: true, inserted: 0, totalRows: 5, validCount: 3, skippedCount: 2 });
    expect(res.data.skipped).toBeUndefined();
    expect(await total(id)).toBe(5);
  });

  it("a dry run says what would be imported and skipped, and imports nothing", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", url: "/?dryRun=1&skipInvalid=1", params: { id }, body: csvForm(MIXED) });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inserted: 0, validCount: 3, skippedCount: 2 });
    expect(res.data.preview.map((r: { full_name: string }) => r.full_name)).toEqual(["An Mixed", "Chi Mixed", "Dung Mixed"]);
    expect(await total(id)).toBe(5);
  });

  it("imports only the valid rows and reports the skipped ones with line numbers, values and reasons", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", url: "/?skipInvalid=1", params: { id }, body: csvForm(MIXED) });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inserted: 3, totalRows: 5, validCount: 3, skippedCount: 2, header: ["Full name", "Email", "Plan"] });
    expect(res.data.skipped).toEqual([
      { line: 3, cells: ["Binh Mixed", "not-an-email", "Free"], errors: [{ column: "Email", message: 'Email "not-an-email" is not a valid email' }] },
      {
        line: 6,
        cells: ["", "d@x.co", "Gold"],
        errors: [
          { column: "Full name", message: "Full name is required" },
          { column: "Plan", message: 'Plan "Gold" is not one of: Free, Pro, Enterprise' },
        ],
      },
    ]);
    expect(await total(id)).toBe(8);
    expect(await mixedCount(id)).toBe(3);
  });

  it("imports a fully valid file like a normal import, with nothing skipped", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", url: "/?skipInvalid=1", params: { id }, body: csvForm("Full name,Plan\nEm Clean,Pro\nGiang Clean,Free\n") });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inserted: 2, validCount: 2, skippedCount: 0, skipped: [] });
    expect(await total(id)).toBe(7);
  });

  it("imports nothing, without failing, when every row is invalid", async () => {
    const id = await seedCustomers();
    const res = await call(importRoute.POST, { method: "POST", url: "/?skipInvalid=1", params: { id }, body: csvForm("Full name,Plan\nA,Gold\n,Pro\n") });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, inserted: 0, validCount: 0, skippedCount: 2 });
    expect(await total(id)).toBe(5);
  });

  it("still refuses a file whose columns are wrong, even with skipInvalid", async () => {
    const id = await seedCustomers();
    for (const csv of ["Email\na@b.co\n", "Full name,Plan,FULL_NAME\nA,Pro,B\n", 'Full name,Plan\n"Broken,Pro\n']) {
      const res = await call(importRoute.POST, { method: "POST", url: "/?skipInvalid=1", params: { id }, body: csvForm(csv) });
      expect(res.status, csv).toBe(422);
      expect(res.data, csv).toMatchObject({ ok: false, fileOk: false, inserted: 0 });
    }
    expect(await total(id)).toBe(5);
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
