import { describe, expect, it } from "vitest";
import { binSql, MISSING_ID } from "../helpers/ids";
import { sql } from "drizzle-orm";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as templates from "@/app/api/templates/route";
import { actionRuns } from "@/db/schema";
import { db } from "@/lib/db";
import { createUser, testUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

type Row = { id: string; data: Record<string, unknown> };
const SMS = { channel: "sms", recipientKey: "phone", body: "Hi {{full_name}}" };
const count = async (table: string, where = "1=1") =>
  Number(((await db().execute(sql.raw(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))) as unknown as [[{ n: number }]])[0][0].n);
const del = (id: string, cookie?: string) => call(database.DELETE, { method: "DELETE", params: { id }, ...(cookie ? { cookie } : {}) });

/**
 * Customers with three views: "Pro", "Pro step" (a next step made from Pro: a view-to-view link) and "Other".
 * Pro has a view column with a value, a form and a view template; the step copies Pro's column and value.
 */
async function setup() {
  const id = await seedCustomers({ indexed: true }); // so there are index rows to delete
  const mk = (json: object) => call(views.POST, { method: "POST", params: { id }, json: { filter: and(), sorts: [], ...json } });
  const pro = (await mk({ name: "Pro", filter: and(cond("plan", "equals", "Pro")) })).data.id as string;
  await call(viewColumns.POST, { method: "POST", params: { viewId: pro }, json: { name: "Stage", type: "text" } });
  const rows = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records as Row[];
  const an = rows.find((r) => r.data.full_name === "An Nguyen")!.id;
  await call(cells.PUT, { method: "PUT", params: { viewId: pro }, json: { cells: [{ recordId: an, columnKey: "stage", value: "Won" }] } });
  await call(forms.POST, {
    method: "POST",
    params: { viewId: pro },
    json: { name: "Feedback", provider: "other", formUrl: "https://tally.so/r/x", identifierKey: "email" },
  });
  await call(templates.POST, { method: "POST", json: { name: "Pro only", viewId: pro, channel: "sms", body: "Hi" } });
  await call(templates.POST, { method: "POST", json: { name: "Workspace", channel: "sms", body: "Hi" } });
  const step = (await mk({ name: "Pro step", fromViewId: pro })).data.id as string;
  const other = (await mk({ name: "Other" })).data.id as string;
  return { id, pro, step, other };
}

/** Everything that belongs to the database, counted. */
async function snapshot(id: string) {
  const viewsOf = `SELECT id FROM nf_views WHERE database_id = ${binSql(id)}`;
  const viewColsOf = `SELECT id FROM nf_view_columns WHERE view_id IN (${viewsOf})`;
  const colsOf = `SELECT id FROM nf_columns WHERE database_id = ${binSql(id)}`;
  return {
    database: await count("nf_databases", `id = ${binSql(id)}`),
    views: await count("nf_views", `database_id = ${binSql(id)}`),
    viewColumns: await count("nf_view_columns", `view_id IN (${viewsOf})`),
    cellValues: await count("nf_view_cell_values", `column_id IN (${viewColsOf})`),
    forms: await count("nf_view_forms", `view_id IN (${viewsOf})`),
    templates: await count("nf_email_templates", `view_id IN (${viewsOf})`),
    records: await count("records", `database_id = ${binSql(id)}`),
    columns: await count("nf_columns", `database_id = ${binSql(id)}`),
    index: await count("record_index", `column_id IN (${colsOf})`),
    runs: await count("action_runs", `database_id = ${binSql(id)}`),
  };
}

describe("DELETE /api/databases/:id", () => {
  it("deletes the database with its views, view-to-view links, rows and columns", async () => {
    const { id, pro, step } = await setup();
    const full = await snapshot(id);
    expect(full).toMatchObject({ database: 1, views: 3, viewColumns: 2, cellValues: 2, forms: 1, templates: 1, records: 5, columns: 8 });
    expect(full.index).toBeGreaterThan(0);
    const keep = await seedCustomers(); // another database in the same workspace is untouched
    const keepBefore = await snapshot(keep);
    expect(await count("nf_views", `parent_view_id = ${binSql(pro)}`)).toBe(1);

    const res = await del(id);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({
      deleted: { views: 3, viewLinks: 1, viewColumns: 2, cellValues: 2, forms: 1, templates: 1, records: 5, columns: 8 },
    });

    const before = await snapshot(id);
    expect(before).toEqual({ database: 0, views: 0, viewColumns: 0, cellValues: 0, forms: 0, templates: 0, records: 0, columns: 0, index: 0, runs: 0 });
    // Gone everywhere, not just under ids that no longer exist.
    expect(await count("nf_view_cell_values")).toBe(0);
    expect(await count("nf_view_forms")).toBe(0);
    // The workspace-wide template stays; the view template went with its view.
    expect(await count("nf_email_templates")).toBe(1);
    expect(await snapshot(keep)).toEqual(keepBefore);

    // Read back through the API: the database and its views are gone.
    expect((await call(database.GET, { params: { id } })).status).toBe(404);
    expect((await call(view.GET, { params: { viewId: pro } })).status).toBe(404);
    expect((await call(view.GET, { params: { viewId: step } })).status).toBe(404);
    expect((await del(id)).status).toBe(404);
  });

  it("deletes a database without views", async () => {
    const id = await seedCustomers();
    const res = await del(id);
    expect(res.status).toBe(200);
    expect(res.data.deleted).toEqual({ views: 0, viewLinks: 0, viewColumns: 0, cellValues: 0, forms: 0, templates: 0, records: 5, columns: 8 });
  });

  it("refuses (409) when one of its views has actions, and deletes nothing", async () => {
    const { id, step } = await setup();
    await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: step }, json: { ...SMS, name: "Later" } });
    await call(actions.POST, { method: "POST", params: { viewId: step }, json: { ...SMS, name: "Now" } });
    const before = await snapshot(id);
    expect(before.runs).toBe(2);

    const res = await del(id);
    expect(res.status).toBe(409);
    expect(res.data.error).toBe("Can't delete “Customers”: view “Pro step” has 2 actions. A database source with actions can't be deleted.");
    expect(res.data.details).toEqual({ reason: "has_actions", blockers: [{ kind: "view", viewId: step, name: "Pro step", actions: 2 }] });
    expect(await snapshot(id)).toEqual(before);
    expect((await call(database.GET, { params: { id } })).status).toBe(200);
  });

  it("refuses (409) when the database itself has actions, and deletes nothing", async () => {
    const { id } = await setup();
    // An action of the database that no view owns (its view is gone).
    await db()
      .insert(actionRuns)
      .values({ databaseId: id, workspaceId: testUser().workspaceId, viewId: null, channel: "sms", provider: "mock", status: "completed", config: SMS as never });
    const before = await snapshot(id);

    const res = await del(id);
    expect(res.status).toBe(409);
    expect(res.data.error).toContain("the database itself has 1 action");
    expect(res.data.details.blockers).toEqual([{ kind: "database", actions: 1 }]);
    expect(await snapshot(id)).toEqual(before);
  });

  it("names the database and every view that blocks it", async () => {
    const { id, pro, other } = await setup();
    await db()
      .insert(actionRuns)
      .values({ databaseId: id, workspaceId: testUser().workspaceId, viewId: null, channel: "sms", provider: "mock", status: "completed", config: SMS as never });
    await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: pro }, json: { ...SMS, name: "A" } });
    await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: other }, json: { ...SMS, name: "B" } });

    const res = await del(id);
    expect(res.status).toBe(409);
    expect(res.data.details.blockers).toEqual([
      { kind: "database", actions: 1 },
      { kind: "view", viewId: pro, name: "Pro", actions: 1 },
      { kind: "view", viewId: other, name: "Other", actions: 1 },
    ]);
  });

  it("can be deleted once the view with actions is deleted", async () => {
    const { id, pro } = await setup();
    await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: pro }, json: { ...SMS, name: "Later" } });
    expect((await del(id)).status).toBe(409);
    expect((await call(view.DELETE, { method: "DELETE", params: { viewId: pro } })).status).toBe(200);
    const res = await del(id);
    expect(res.status).toBe(200);
    expect(res.data.deleted).toMatchObject({ views: 2, viewLinks: 0 });
  });

  it("can't reach another account's database", async () => {
    const { id } = await setup();
    const before = await snapshot(id);
    const other = await createUser("someone@example.com");
    expect((await del(id, other.cookie)).status).toBe(404);
    expect((await call(database.DELETE, { method: "DELETE", params: { id }, cookie: null })).status).toBe(401);
    expect(await snapshot(id)).toEqual(before);
  });

  it("answers 400 for a bad id and 404 for a missing one", async () => {
    expect((await call(database.DELETE, { method: "DELETE", params: { id: "abc" } })).status).toBe(400);
    expect((await del(MISSING_ID)).status).toBe(404);
  });
});
