import { describe, expect, it, vi } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as records from "@/app/api/databases/[id]/records/route";
import * as record from "@/app/api/databases/[id]/records/[recordId]/route";
import * as bulkDelete from "@/app/api/databases/[id]/records/delete/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import { and, call, cond, or } from "../helpers/http";
import { CUSTOMERS, seedCustomers } from "../helpers/db";
import type { RecordData } from "@/lib/types";

type Row = RecordData & Record<string, any>;
const names = (rows: Row[]) => rows.map((r) => r.full_name).sort();

async function queryNames(id: string, filter: object) {
  const res = await call(query.POST, { method: "POST", params: { id }, json: { filter } });
  expect(res.status).toBe(200);
  expect(res.data.total).toBe(res.data.records.length);
  return names(res.data.records.map((r: { data: Row }) => r.data));
}

// Each filter is checked against the same predicate evaluated in JavaScript.
const CASES: [string, object, (r: Row) => boolean][] = [
  ["text contains (case-insensitive)", cond("full_name", "contains", "NG"), (r) => /ng/i.test(r.full_name)],
  ["text does not contain", cond("full_name", "not_contains", "an"), (r) => !/an/i.test(r.full_name)],
  ["text is", cond("full_name", "equals", "chi le"), (r) => r.full_name === "Chi Le"],
  ["text starts with", cond("full_name", "starts_with", "b"), (r) => r.full_name.startsWith("B")],
  ["text ends with", cond("full_name", "ends_with", "pham"), (r) => r.full_name.endsWith("Pham")],
  ["LIKE wildcards are literal", cond("full_name", "contains", "%_"), (r) => r.full_name.includes("%_")],
  ["email is empty", cond("email", "is_empty"), (r) => r.email == null],
  ["phone is not empty", cond("phone", "is_not_empty"), (r) => r.phone != null],
  ["number =", cond("lifetime_value", "equals", "0"), (r) => r.lifetime_value === 0],
  ["number ≠ includes empties", cond("lifetime_value", "not_equals", "0"), (r) => r.lifetime_value !== 0],
  ["number >", cond("lifetime_value", "gt", "450"), (r) => r.lifetime_value != null && r.lifetime_value > 450],
  ["number ≤ decimal", cond("lifetime_value", "lte", "9800.5"), (r) => r.lifetime_value != null && r.lifetime_value <= 9800.5],
  ["number is empty", cond("lifetime_value", "is_empty"), (r) => r.lifetime_value == null],
  ["date is", cond("signed_up", "equals", "2025-01-10"), (r) => r.signed_up === "2025-01-10"],
  ["date before", cond("signed_up", "before", "2025-01-10"), (r) => r.signed_up != null && r.signed_up < "2025-01-10"],
  ["date on or after", cond("signed_up", "on_or_after", "2025-07-20"), (r) => r.signed_up != null && r.signed_up >= "2025-07-20"],
  ["checkbox checked", cond("subscribed", "is_true"), (r) => r.subscribed === true],
  ["checkbox unchecked", cond("subscribed", "is_false"), (r) => r.subscribed !== true],
  ["select is", cond("plan", "equals", "pro"), (r) => r.plan === "Pro"],
  ["select is not (includes empties)", cond("city", "not_equals", "Hanoi"), (r) => r.city !== "Hanoi"],
  ["select is any of", cond("plan", "is_any_of", ["Pro", "Enterprise"]), (r) => r.plan !== "Free"],
  ["select is none of", cond("city", "is_none_of", ["Hanoi", "Singapore"]), (r) => !["Hanoi", "Singapore"].includes(r.city)],
  [
    "OR of a condition and a nested AND group",
    or(cond("city", "equals", "Hanoi"), and(cond("plan", "equals", "Enterprise"), cond("subscribed", "is_true"))),
    (r) => r.city === "Hanoi" || (r.plan === "Enterprise" && r.subscribed === true),
  ],
];

// Every query is run twice: reading the JSON documents (indexed: false) and reading the lookup index (true).
// Both must give the same rows, in the same order.
describe.each([false, true])("POST /api/databases/:id/records/query (indexed: %s)", (indexed) => {
  const seed = () => seedCustomers({ indexed });

  it.each(CASES)("filter: %s", async (_label, node, predicate) => {
    const id = await seed();
    const filter = "type" in node && (node as { type: string }).type === "group" ? node : and(node);
    expect(await queryNames(id, filter)).toEqual(names(CUSTOMERS.filter((r) => predicate(r as Row))));
  });

  it("sorts (empty values first when ascending, last when descending), and paginates", async () => {
    const id = await seed();
    const asc = await call(query.POST, {
      method: "POST",
      params: { id },
      json: { sorts: [{ columnKey: "lifetime_value", direction: "asc" }], pageSize: 10 },
    });
    expect(asc.data.records.map((r: { data: Row }) => r.data.lifetime_value)).toEqual([null, 0, 450, 1200, 9800.5]);

    const page2 = await call(query.POST, {
      method: "POST",
      params: { id },
      json: { sorts: [{ columnKey: "full_name", direction: "desc" }], page: 2, pageSize: 2 },
    });
    expect(page2.data.total).toBe(5);
    expect(page2.data.records.map((r: { data: Row }) => r.data.full_name)).toEqual(["Chi Le", "Binh Tran"]);
  });

  it("rejects unknown columns, bad operators and bad values", async () => {
    const id = await seed();
    for (const f of [cond("nope", "equals", "x"), cond("plan", "gt", "1"), cond("lifetime_value", "gt", "abc")]) {
      const res = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(f) } });
      expect(res.status).toBe(400);
    }
    const badShape = await call(query.POST, { method: "POST", params: { id }, json: { pageSize: 10_000 } });
    expect(badShape.status).toBe(400);
  });
});

describe("record create / update / delete", () => {
  it("validates and normalizes a new row", async () => {
    const id = await seedCustomers();
    const bad = await call(records.POST, { method: "POST", params: { id }, json: { data: { full_name: "", email: "x", plan: "Gold", extra: 1 } } });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.data.details.fields).sort()).toEqual(["email", "extra", "full_name", "plan"]);

    const ok = await call(records.POST, {
      method: "POST",
      params: { id },
      json: { data: { full_name: "Test", email: "T@X.io", phone: "+1 (415) 555-0123", plan: "pro", lifetime_value: "12.5", subscribed: "yes" } },
    });
    expect(ok.status).toBe(201);
    expect(ok.data.data).toMatchObject({ email: "t@x.io", phone: "+14155550123", plan: "Pro", lifetime_value: 12.5, subscribed: true, city: null });
  });

  it("updates only the given cells and validates them", async () => {
    const id = await seedCustomers();
    const { data } = await call(query.POST, { method: "POST", params: { id }, json: { pageSize: 1 } });
    const recordId = data.records[0].id;

    expect((await call(record.PATCH, { method: "PATCH", params: { id, recordId }, json: { data: { lifetime_value: "99", city: null } } })).status).toBe(200);
    expect((await call(record.PATCH, { method: "PATCH", params: { id, recordId }, json: { data: { signed_up: "2025-13-01" } } })).status).toBe(400);
    expect((await call(record.PATCH, { method: "PATCH", params: { id, recordId }, json: { data: { full_name: null } } })).status).toBe(400);

    const after = await call(query.POST, { method: "POST", params: { id }, json: { pageSize: 1 } });
    expect(after.data.records[0].data).toMatchObject({ full_name: "An Nguyen", lifetime_value: 99, city: null, plan: "Pro" });
  });

  it("returns 404 when updating a row of another database", async () => {
    const id = await seedCustomers();
    const res = await call(record.PATCH, { method: "PATCH", params: { id, recordId: MISSING_ID }, json: { data: { plan: "Pro" } } });
    expect(res.status).toBe(404);
  });

  it("deletes one row and many rows", async () => {
    const id = await seedCustomers();
    const ids = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records.map((r: { id: string }) => r.id);
    expect((await call(record.DELETE, { method: "DELETE", params: { id, recordId: ids[0] } })).status).toBe(204);
    const bulk = await call(bulkDelete.POST, { method: "POST", params: { id }, json: { ids: [ids[1], ids[2], MISSING_ID] } });
    expect(bulk.data).toEqual({ deleted: 2 });
    expect((await call(query.POST, { method: "POST", params: { id }, json: {} })).data.total).toBe(2);
  });
});

describe("totals", () => {
  it("caps the count and says so, instead of counting millions of rows", async () => {
    const id = await seedCustomers();
    vi.stubEnv("NFILTER_COUNT_CAP", "3");
    const res = await call(query.POST, { method: "POST", params: { id }, json: {} });
    expect(res.data).toMatchObject({ total: 3, totalCapped: true });
    expect(res.data.records).toHaveLength(5); // the page itself is not capped
    const exact = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("plan", "equals", "Free")) } });
    expect(exact.data).toMatchObject({ total: 1, totalCapped: false });
    vi.unstubAllEnvs();
  });

  it("skips the count when includeTotal is false", async () => {
    const id = await seedCustomers();
    const res = await call(query.POST, { method: "POST", params: { id }, json: { includeTotal: false, pageSize: 2 } });
    expect(res.data.total).toBeNull();
    expect(res.data.records).toHaveLength(2);
  });

  it("returns only the count when countOnly is true", async () => {
    const id = await seedCustomers();
    const res = await call(query.POST, { method: "POST", params: { id }, json: { countOnly: true } });
    expect(res.data.records).toEqual([]);
    expect(res.data.total).toBeGreaterThan(0);
  });
});
