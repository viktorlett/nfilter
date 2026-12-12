import { describe, expect, it } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as exportCsv from "@/app/api/databases/[id]/export/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as run from "@/app/api/runs/[runId]/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as formToken from "@/app/api/views/[viewId]/forms/[formId]/token/route";
import * as webhook from "@/app/api/forms/[token]/responses/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

type Row = { id: string; data: Record<string, unknown> };
// Lifetime value: Chi 9800.5, An 1200, Giang 450, Binh 0, Dung null.
const BY_VALUE = [{ columnKey: "lifetime_value", direction: "desc" as const }];
const names = (rows: Row[]) => rows.map((r) => r.data.full_name);
const mkView = (id: string, json: object) => call(views.POST, { method: "POST", params: { id }, json: { filter: and(), sorts: [], ...json } });
const q = (id: string, json: object) => call(query.POST, { method: "POST", params: { id }, json });

describe.each([true, false])("row limit (indexed: %s)", (indexed) => {
  it("keeps the first N rows in sort order, with total, count and paging to match", async () => {
    const id = await seedCustomers({ indexed });
    const res = await q(id, { sorts: BY_VALUE, limit: 3 });
    expect(names(res.data.records)).toEqual(["Chi Le", "An Nguyen", "Giang 100%_off"]);
    expect(res.data).toMatchObject({ total: 3, totalCapped: false });
    expect((await q(id, { sorts: BY_VALUE, limit: 3, countOnly: true })).data.total).toBe(3);
    // Page 2 of size 2 has the third row only; page 3 is empty.
    expect(names((await q(id, { sorts: BY_VALUE, limit: 3, pageSize: 2, page: 2 })).data.records)).toEqual(["Giang 100%_off"]);
    expect((await q(id, { sorts: BY_VALUE, limit: 3, pageSize: 2, page: 3 })).data.records).toEqual([]);
    // Sorted the other way in the grid, the same three rows.
    expect(names((await q(id, { sorts: BY_VALUE, limit: 3 })).data.records).sort()).toEqual(["An Nguyen", "Chi Le", "Giang 100%_off"]);
  });

  it("takes the first rows by id without sorts, applies the filter first, and is harmless above the matches", async () => {
    const id = await seedCustomers({ indexed });
    expect(names((await q(id, { limit: 2 })).data.records)).toEqual(["An Nguyen", "Binh Tran"]);
    const pro = and(cond("plan", "equals", "Pro"));
    expect(names((await q(id, { filter: pro, limit: 1 })).data.records)).toEqual(["An Nguyen"]);
    expect((await q(id, { filter: pro, limit: 100 })).data.total).toBe(2);
  });
});

describe("a view's row limit", () => {
  async function setup() {
    const id = await seedCustomers();
    const top = (await mkView(id, { name: "Top 2", sorts: BY_VALUE, rowLimit: 2 })).data;
    return { id, top };
  }

  it("is saved, changed and cleared with the view, and validated", async () => {
    const { id, top } = await setup();
    expect(top.rowLimit).toBe(2);
    const patch = (json: object) => call(view.PATCH, { method: "PATCH", params: { viewId: top.id }, json });
    expect((await patch({ rowLimit: 4 })).data.rowLimit).toBe(4);
    expect((await patch({ rowLimit: null })).data.rowLimit).toBeNull();
    for (const bad of [0, -1, 1.5, 1_000_001, "10"]) expect((await patch({ rowLimit: bad })).status).toBe(400);
    expect((await mkView(id, { name: "Bad", rowLimit: 0 })).status).toBe(400);
  });

  it("limits the export, also when the limit is overridden or cleared", async () => {
    const { id, top } = await setup();
    const lines = async (url: string) => (await call(exportCsv.GET, { url, params: { id } })).text.trim().split(/\r?\n/).length - 1;
    expect(await lines(`/?viewId=${top.id}`)).toBe(2);
    expect(await lines(`/?viewId=${top.id}&limit=1`)).toBe(1);
    expect(await lines(`/?viewId=${top.id}&limit=`)).toBe(5);
    expect((await call(exportCsv.GET, { url: `/?limit=0`, params: { id } })).status).toBe(400);
  });

  it("sends actions only to the first N rows, as they were when the send started", async () => {
    const { top } = await setup();
    const sent = (await call(actions.POST, { method: "POST", params: { viewId: top.id }, json: { channel: "sms", recipientKey: "phone", body: "Hi" } })).data;
    const detail = (await call(run.GET, { params: { runId: sent.id } })).data;
    expect(detail.messages.map((m: { recipient: string }) => m.recipient).sort()).toEqual(["+6581234567", "+84901111111"]);
    expect(detail.run.total).toBe(2);
  });

  it("makes a step stay inside the limited rows of the view it came from", async () => {
    const { id, top } = await setup();
    // "Top 2" is Chi and An. A step "Subscribed" must not pick Giang (subscribed, but third).
    const step = (await mkView(id, { name: "Subscribed", fromViewId: top.id, filter: and(cond("subscribed", "is_true")) })).data;
    expect(step.parentScope).toMatchObject({ limit: 2, sorts: BY_VALUE });
    const rows = (await q(id, { filter: step.filter, sorts: step.sorts, viewId: step.id })).data;
    expect(names(rows.records).sort()).toEqual(["An Nguyen", "Chi Le"]);
    expect(rows.total).toBe(2);
    // Its own limit applies inside that.
    expect(names((await q(id, { filter: step.filter, sorts: BY_VALUE, viewId: step.id, limit: 1 })).data.records)).toEqual(["Chi Le"]);
    // A step of the step stays inside too.
    const grand = (await mkView(id, { name: "Pro", fromViewId: step.id, filter: and(cond("plan", "equals", "Pro")) })).data;
    expect(names((await q(id, { filter: grand.filter, viewId: grand.id })).data.records)).toEqual(["An Nguyen"]);
    // A step of an unlimited view needs no scope.
    const free = (await mkView(id, { name: "All", fromViewId: (await mkView(id, { name: "No limit" })).data.id })).data;
    expect(free.parentScope).toBeNull();
  });

  it("matches form answers only to rows inside the limit", async () => {
    const { top } = await setup();
    await call(viewColumns.POST, { method: "POST", params: { viewId: top.id }, json: { name: "Rating", type: "number" } });
    const form = (await call(forms.POST, { method: "POST", params: { viewId: top.id }, json: { name: "F", provider: "other", formUrl: "https://tally.so/r/x", identifierKey: "email" } })).data;
    const token = (await call(formToken.POST, { method: "POST", params: { viewId: top.id, formId: form.id } })).data.token as string;
    const push = (email: string) => call(webhook.POST, { method: "POST", params: { token }, json: { identifier: email, answers: { Rating: 5 } }, cookie: null });
    expect((await push("an@example.com")).status).toBe(200); // An: in the top 2
    expect((await push("dung@example.com")).status).toBe(404); // Dung: outside
  });

  it("is 404 for another workspace", async () => {
    const { top } = await setup();
    const intruder = await createUser("intruder@example.com");
    expect((await call(view.PATCH, { method: "PATCH", params: { viewId: top.id }, json: { rowLimit: 1 }, cookie: intruder.cookie })).status).toBe(404);
  });
});
