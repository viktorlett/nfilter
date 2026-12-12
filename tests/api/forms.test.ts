import { afterEach, describe, expect, it, vi } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as formRoute from "@/app/api/views/[viewId]/forms/[formId]/route";
import * as formToken from "@/app/api/views/[viewId]/forms/[formId]/token/route";
import * as responses from "@/app/api/views/[viewId]/forms/[formId]/responses/route";
import * as webhook from "@/app/api/forms/[token]/responses/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import { mockProvider } from "@/lib/actions/providers/mock";
import { MAX_VIEW_FORMS } from "@/lib/types";
import { seedCustomers } from "../helpers/db";
import { and, call, cond, csvForm } from "../helpers/http";

afterEach(() => vi.restoreAllMocks());

const GOOGLE = "https://docs.google.com/forms/d/e/1FAIpQLSf_abc/viewform";
type Row = { id: string; data: Record<string, unknown>; viewData?: Record<string, unknown> };

/** Customers with a "Pro and Enterprise" view (An, Chi, Dung, Giang) and one Google form matched by email. */
async function setup(form: object = {}) {
  const id = await seedCustomers();
  const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Paid", filter: and(cond("plan", "is_any_of", ["Pro", "Enterprise"])), sorts: [] } }))
    .data.id as string;
  const created = await call(forms.POST, {
    method: "POST",
    params: { viewId },
    json: { name: "Feedback", provider: "google", formUrl: GOOGLE, identifierKey: "email", prefill: { "111": "email", "222": "full_name" }, ...form },
  });
  return { id, viewId, form: created.data };
}

const viewRows = async (id: string, viewId: string) =>
  (await call(query.POST, { method: "POST", params: { id }, json: { viewId, pageSize: 50 } })).data.records as Row[];
const byName = (rows: Row[], name: string) => rows.find((r) => r.data.full_name === name)!;
const importCsv = (viewId: string, formId: string, csv: string, q = "") =>
  call(responses.POST, { method: "POST", url: `/?${q}`, params: { viewId, formId }, body: csvForm(csv) });
const push = (token: string, json: object) => call(webhook.POST, { method: "POST", params: { token }, json, cookie: null });

describe("view forms", () => {
  it("links a form, returns the webhook token once and lists it with the view", async () => {
    const { viewId, form } = await setup();
    expect(form).toMatchObject({ name: "Feedback", key: "feedback", provider: "google", identifierKey: "email", prefill: { "111": "email", "222": "full_name" } });
    expect(form.token).toMatch(/^[A-Za-z0-9_-]{30,}$/);
    const listed = (await call(forms.GET, { params: { viewId } })).data;
    expect(listed).toHaveLength(1);
    expect(listed[0]).not.toHaveProperty("token");
    expect(listed[0]).not.toHaveProperty("tokenHash");
    expect((await call(view.GET, { params: { viewId } })).data.forms.map((f: { key: string }) => f.key)).toEqual(["feedback"]);
  });

  it("validates links, columns and the one-form-per-view limit", async () => {
    const { viewId: withForm, id } = await setup();
    const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Empty", filter: and(), sorts: [] } })).data.id;
    const make = (json: object) =>
      call(forms.POST, { method: "POST", params: { viewId }, json: { name: "X", provider: "google", formUrl: GOOGLE, identifierKey: "email", ...json } });
    expect((await make({ formUrl: "https://evil.example/forms" })).status).toBe(400);
    expect((await make({ formUrl: "javascript:alert(1)", provider: "other" })).status).toBe(400);
    expect((await make({ formUrl: "http://docs.google.com/forms/d/x" })).status).toBe(400);
    expect((await make({ identifierKey: "nope" })).status).toBe(400);
    expect((await make({ prefill: { abc: "email" } })).status).toBe(400);
    expect((await make({ prefill: { "1": "nope" } })).status).toBe(400);
    expect((await make({ provider: "microsoft", formUrl: "https://forms.office.com/r/x", prefill: { "1": "email" } })).status).toBe(400);
    expect((await make({})).status).toBe(201);
    // One form per view: a second one is refused until the first is deleted.
    expect(MAX_VIEW_FORMS).toBe(1);
    expect((await make({ name: "One more" })).data.error).toBe("This view already has a form. Edit or delete it to link another one.");
    const second = await call(forms.POST, { method: "POST", params: { viewId: withForm }, json: { name: "Second", provider: "google", formUrl: GOOGLE, identifierKey: "email" } });
    expect(second.status).toBe(400);
  });

  it("edits and deletes a form; other views can't reach it", async () => {
    const { id, viewId, form } = await setup();
    const other = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Other", filter: and(), sorts: [] } })).data.id;
    const patch = (v: string, json: object) => call(formRoute.PATCH, { method: "PATCH", params: { viewId: v, formId: form.id }, json });
    expect((await patch(viewId, { name: "NPS", provider: "microsoft", formUrl: "https://forms.office.com/r/abc", prefill: {} })).data).toMatchObject({
      name: "NPS",
      key: "feedback",
      provider: "microsoft",
    });
    expect((await patch(viewId, { prefill: { "1": "email" } })).status).toBe(400); // Microsoft can't pre-fill
    expect((await patch(other, { name: "X" })).status).toBe(404);
    expect((await call(formRoute.DELETE, { method: "DELETE", params: { viewId: other, formId: form.id } })).status).toBe(404);
    expect((await call(formRoute.DELETE, { method: "DELETE", params: { viewId, formId: form.id } })).status).toBe(204);
    expect((await call(forms.GET, { params: { viewId } })).data).toEqual([]);
  });
});

describe("form links in messages", () => {
  it("sends each row its own pre-filled link, and a run keeps the links it started with", async () => {
    const { viewId } = await setup();
    await call(view.PATCH, { method: "PATCH", params: { viewId }, json: { filter: and(cond("full_name", "equals", "An Nguyen")) } });
    const send = vi.spyOn(mockProvider, "send");
    const res = await call(actions.POST, {
      method: "POST",
      params: { viewId },
      json: { channel: "email", recipientKey: "email", subject: "Hi {{full_name}}", body: "Tell us: {{form_link}} / {{form_link:feedback}}" },
    });
    expect(res.status).toBe(201);
    const body = send.mock.calls[0][0].body;
    const link = `${GOOGLE}?usp=pp_url&entry.111=an%40example.com&entry.222=An+Nguyen`;
    expect(body).toBe(`Tell us: ${link} / ${link}`);
    expect(res.data.config.forms).toEqual([{ key: "feedback", provider: "google", formUrl: GOOGLE, prefill: { "111": "email", "222": "full_name" } }]);
  });

  it("rejects form placeholders the view doesn't have", async () => {
    const id = await seedCustomers();
    const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "No forms", filter: and(), sorts: [] } })).data.id;
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "{{form_link}}" } });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/\{\{form_link\}\}/);
  });
});

describe("importing responses", () => {
  const CSV =
    "Timestamp,Email Address,How likely are you to recommend us?,Comments,Full name\n" +
    "12/9/2026 10:00:00,an@example.com,9,Great,An\n" +
    "12/8/2026 09:00:00,AN@example.com ,3,Old answer,An\n" + // older: loses to the line above
    "12/9/2026 11:00:00,chi@example.com,x,Hmm,Chi\n" + // Chi has no email in the data: skipped, but "x" still makes the new column text
    "12/9/2026 12:00:00,binh@example.com,7,Not in view,Binh\n" + // Free plan: not in the view
    "12/9/2026 13:00:00,nobody@example.com,8,Who?,Nobody\n";

  it("checks first, then creates the missing view columns and fills them; the latest response wins", async () => {
    const { id, viewId, form } = await setup();
    const check = await importCsv(viewId, form.id, CSV, "dryRun=1&createColumns=1");
    expect(check.status).toBe(200);
    expect(check.data).toMatchObject({ fileOk: true, totalRows: 5, matchedCount: 2, skippedCount: 3, updated: 0, identifierHeader: "Email Address", timestampHeader: "Timestamp" });
    expect(check.data.answers.map((a: { name: string; type: string; isNew: boolean }) => [a.name, a.type, a.isNew])).toEqual([
      ["How likely are you to recommend us?", "text", true], // "x" makes it text
      ["Comments", "text", true],
    ]);
    expect(check.data.ignored).toEqual(["Full name"]);
    expect(check.data.skipped.map((s: { line: number; errors: { message: string }[] }) => [s.line, s.errors[0].message])).toEqual([
      [4, 'No row in this view has Email "chi@example.com"'],
      [5, 'No row in this view has Email "binh@example.com"'],
      [6, 'No row in this view has Email "nobody@example.com"'],
    ]);
    expect((await call(view.GET, { params: { viewId } })).data.columns).toEqual([]); // nothing written yet

    const done = await importCsv(viewId, form.id, CSV, "createColumns=1");
    expect(done.status).toBe(200);
    expect(done.data.updated).toBe(4);
    const cols = (await call(view.GET, { params: { viewId } })).data.columns.map((c: { key: string }) => c.key);
    expect(cols).toEqual(["how_likely_are_you_to_recommend_us", "comments"]);
    const rows = await viewRows(id, viewId);
    expect(byName(rows, "An Nguyen").viewData).toEqual({ how_likely_are_you_to_recommend_us: "9", comments: "Great" });
    expect(byName(rows, "Chi Le").viewData).toEqual({ how_likely_are_you_to_recommend_us: null, comments: null }); // Chi has no email
    expect(byName(rows, "Giang 100%_off").viewData).toMatchObject({ comments: "Great" }); // shares An's email
  });

  it("fills existing typed view columns and skips answers that don't fit them", async () => {
    const { id, viewId, form } = await setup();
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Score", type: "number" } });
    const csv = "Email,Score,Extra\nan@example.com,8,x\ndung@example.com,lots,y\n";
    const res = await importCsv(viewId, form.id, csv); // no createColumns: Extra is ignored
    expect(res.data).toMatchObject({ matchedCount: 1, skippedCount: 1, ignored: ["Extra"], updated: 2 });
    expect(res.data.skipped[0].errors[0].message).toBe('Score "lots" is not a number');
    const rows = await viewRows(id, viewId);
    expect(byName(rows, "An Nguyen").viewData).toEqual({ score: 8 });
    expect(byName(rows, "Dung Pham").viewData).toEqual({ score: null });
  });

  it("refuses a file without an identifying column, or one that would pass the column limit", async () => {
    const { viewId, form } = await setup();
    const none = await importCsv(viewId, form.id, "Name,Score\nAn,1\n");
    expect(none.status).toBe(422);
    expect(none.data.issues[0]).toMatch(/identifies the row/);
    const many = Array.from({ length: 21 }, (_, i) => `Q${i}`);
    const tooMany = await importCsv(viewId, form.id, `Email,${many.join(",")}\nan@example.com,${many.map(() => "a").join(",")}\n`, "createColumns=1");
    expect(tooMany.status).toBe(422);
    expect((await call(view.GET, { params: { viewId } })).data.columns).toEqual([]);
    expect((await call(responses.POST, { method: "POST", params: { viewId, formId: form.id }, body: new FormData() })).status).toBe(400);
  });
});

describe("response webhook", () => {
  it("writes one response into the view's own columns by question title, with only the token", async () => {
    const { id, viewId, form } = await setup();
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Rating", type: "number" } });
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Topics", type: "text" } });
    const res = await push(form.token, { identifier: " AN@example.com", answers: { rating: 5, Topics: ["Price", "Support"], "Unknown question": "?" } });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, updated: 4, ignored: ["Unknown question"] }); // An and Giang share the email
    const rows = await viewRows(id, viewId);
    expect(byName(rows, "An Nguyen").viewData).toEqual({ rating: 5, topics: "Price, Support" });
    // Sending the same response again changes nothing.
    expect((await push(form.token, { identifier: "an@example.com", answers: { rating: 5 } })).status).toBe(200);
    expect(byName(await viewRows(id, viewId), "An Nguyen").viewData).toEqual({ rating: 5, topics: "Price, Support" });
  });

  it("answers 404 for unknown tokens and rows outside the view, 400 for bad values", async () => {
    const { viewId, form } = await setup();
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Rating", type: "number" } });
    expect((await push("x".repeat(32), { identifier: "an@example.com", answers: {} })).status).toBe(404);
    expect((await push("bad token!", { identifier: "an@example.com", answers: {} })).status).toBe(404);
    expect((await push(form.token, { identifier: "binh@example.com", answers: { Rating: 1 } })).status).toBe(404); // Free plan: not in view
    expect((await push(form.token, { identifier: "an@example.com", answers: { Rating: "lots" } })).status).toBe(400);
    expect((await push(form.token, { identifier: "", answers: {} })).status).toBe(400);
    const big = await call(webhook.POST, { method: "POST", params: { token: form.token }, body: "x".repeat(70_000), cookie: null });
    expect(big.status).toBe(400);
  });

  it("stops accepting the old token after rotation", async () => {
    const { viewId, form } = await setup();
    const rotated = await call(formToken.POST, { method: "POST", params: { viewId, formId: form.id } });
    expect(rotated.data.token).not.toBe(form.token);
    expect((await push(form.token, { identifier: "an@example.com", answers: {} })).status).toBe(404);
    expect((await push(rotated.data.token, { identifier: "an@example.com", answers: {} })).status).toBe(200);
  });
});
