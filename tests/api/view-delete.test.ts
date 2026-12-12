import { afterEach, describe, expect, it, vi } from "vitest";
import { binSql, MISSING_ID } from "../helpers/ids";
import { uuidSql } from "@/lib/uuid-sql";
import { eq, sql } from "drizzle-orm";
import { actionRuns, jobs } from "@/db/schema";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as impact from "@/app/api/views/[viewId]/impact/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as formToken from "@/app/api/views/[viewId]/forms/[formId]/token/route";
import * as webhook from "@/app/api/forms/[token]/responses/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as templates from "@/app/api/templates/route";
import * as runs from "@/app/api/runs/route";
import { db } from "@/lib/db";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

afterEach(() => vi.restoreAllMocks());

type Row = { id: string; data: Record<string, unknown> };
const SMS = { channel: "sms", recipientKey: "phone", body: "Hi {{full_name}}" };
const count = async (table: string, where = "1=1") =>
  Number(((await db().execute(sql.raw(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))) as unknown as [[{ n: number }]])[0][0].n);

/**
 * Two views of Customers. "Pro" (An, Dung) gets everything a view can own: a view column with a value, a form,
 * a template, a saved action and a sent action (2 messages). "Other" gets a column, value and template too.
 */
async function setup() {
  const id = await seedCustomers();
  const mk = (name: string, filter = and()) => call(views.POST, { method: "POST", params: { id }, json: { name, filter, sorts: [] } });
  const pro = (await mk("Pro", and(cond("plan", "equals", "Pro")))).data.id as string;
  const other = (await mk("Other")).data.id as string;
  const rows = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records as Row[];
  const an = rows.find((r) => r.data.full_name === "An Nguyen")!.id;
  for (const v of [pro, other]) {
    await call(viewColumns.POST, { method: "POST", params: { viewId: v }, json: { name: "Stage", type: "text" } });
    await call(cells.PUT, { method: "PUT", params: { viewId: v }, json: { cells: [{ recordId: an, columnKey: "stage", value: "Won" }] } });
    await call(templates.POST, { method: "POST", json: { name: `T ${v}`, viewId: v, channel: "sms", body: "Hi" } });
  }
  await call(templates.POST, { method: "POST", json: { name: "Workspace", channel: "sms", body: "Hi" } });
  const form = (
    await call(forms.POST, {
      method: "POST",
      params: { viewId: pro },
      json: { name: "Feedback", provider: "other", formUrl: "https://tally.so/r/x", identifierKey: "email" },
    })
  ).data;
  const token = (await call(formToken.POST, { method: "POST", params: { viewId: pro, formId: form.id } })).data.token as string;
  await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: pro }, json: { ...SMS, name: "Later" } });
  await call(actions.POST, { method: "POST", params: { viewId: pro }, json: { ...SMS, name: "Now" } });
  return { id, pro, other, token, an };
}

describe("deleting a view", () => {
  it("counts what would go, without deleting anything", async () => {
    const { pro, other } = await setup();
    const res = await call(impact.GET, { params: { viewId: pro } });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ viewColumns: 1, cellValues: 1, forms: 1, templates: 1, drafts: 1, runs: 1, messages: 2, activeRuns: 0, childViews: 0 });
    expect((await call(impact.GET, { params: { viewId: other } })).data).toMatchObject({ viewColumns: 1, cellValues: 1, forms: 0, templates: 1, runs: 0 });
    expect(await count("nf_views")).toBe(2);
  });

  it("deletes the view and everything it owns, and nothing else", async () => {
    const { id, pro, other, token } = await setup();
    const before = { records: await count("records"), columns: await count("nf_columns") };

    const res = await call(view.DELETE, { method: "DELETE", params: { viewId: pro } });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ deleted: { viewColumns: 1, cellValues: 1, forms: 1, templates: 1, drafts: 1, runs: 1, messages: 2 } });

    // Gone: every row that belonged to the view.
    expect(await count("nf_views", `id = ${binSql(pro)}`)).toBe(0);
    expect(await count("nf_view_columns", `view_id = ${binSql(pro)}`)).toBe(0);
    expect(await count("nf_view_forms")).toBe(0);
    expect(await count("nf_email_templates", `view_id = ${binSql(pro)}`)).toBe(0);
    expect(await count("action_runs")).toBe(0);
    expect(await count("action_messages")).toBe(0);
    expect(await count("jobs", "type = 'action.run'")).toBe(0);
    // The form's sync link stops working.
    expect((await call(webhook.POST, { method: "POST", params: { token }, json: { identifier: "an@example.com", answers: {} }, cookie: null })).status).toBe(404);

    // Kept: database rows and columns, the other view and its data, workspace templates.
    expect(await count("records")).toBe(before.records);
    expect(await count("nf_columns")).toBe(before.columns);
    expect(await count("nf_view_columns", `view_id = ${binSql(other)}`)).toBe(1);
    expect(await count("nf_view_cell_values")).toBe(1);
    expect((await call(templates.GET)).data.map((t: { name: string }) => t.name).sort()).toEqual([`T ${other}`, "Workspace"]);
    const detail = (await call(database.GET, { params: { id } })).data;
    expect(detail.views.map((v: { id: string }) => v.id)).toEqual([other]);
    expect((await call(runs.GET)).data).toEqual([]);

    // A second delete, or a read, finds nothing.
    expect((await call(view.DELETE, { method: "DELETE", params: { viewId: pro } })).status).toBe(404);
    expect((await call(impact.GET, { params: { viewId: pro } })).status).toBe(404);
  });

  it("refuses while a send of the view is in progress, and deletes nothing", async () => {
    const { pro } = await setup();
    await db().execute(sql`UPDATE action_runs SET status = 'running' WHERE view_id = ${uuidSql(pro)} AND status <> 'draft'`);
    expect((await call(impact.GET, { params: { viewId: pro } })).data.activeRuns).toBe(1);
    const res = await call(view.DELETE, { method: "DELETE", params: { viewId: pro } });
    expect(res.status).toBe(409);
    expect(res.data.error).toMatch(/send in progress/);
    expect(await count("nf_views", `id = ${binSql(pro)}`)).toBe(1);
    expect(await count("action_runs")).toBe(2);
    expect(await count("nf_view_forms")).toBe(1);
  });

  it("removes a queued send's job with the view once it is no longer running", async () => {
    const { pro } = await setup();
    const [{ id: runId }] = await db().select({ id: actionRuns.id }).from(actionRuns).where(eq(actionRuns.status, "completed"));
    await db().insert(jobs).values({ type: "action.run", payload: { runId }, status: "failed" });
    await db().insert(jobs).values({ type: "action.run", payload: { runId: MISSING_ID }, status: "failed" });
    expect((await call(view.DELETE, { method: "DELETE", params: { viewId: pro } })).status).toBe(200);
    expect(await count("jobs")).toBe(1); // only the job of a run that isn't this view's
  });

  it("is 404 for a view in another workspace, for both the counts and the delete", async () => {
    const { pro } = await setup();
    const intruder = await createUser("intruder@example.com");
    expect((await call(impact.GET, { params: { viewId: pro }, cookie: intruder.cookie })).status).toBe(404);
    expect((await call(view.DELETE, { method: "DELETE", params: { viewId: pro }, cookie: intruder.cookie })).status).toBe(404);
    expect(await count("nf_views", `id = ${binSql(pro)}`)).toBe(1);
  });
});
