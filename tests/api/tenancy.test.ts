// Every data route must keep workspaces apart: signed-out calls get 401, and another workspace's ids
// answer 404 exactly like ids that don't exist, without reading or changing anything.
import { describe, expect, it } from "vitest";
import * as database from "@/app/api/databases/[id]/route";
import * as dbs from "@/app/api/databases/route";
import * as columns from "@/app/api/databases/[id]/columns/route";
import * as column from "@/app/api/databases/[id]/columns/[columnId]/route";
import * as columnIndex from "@/app/api/databases/[id]/columns/[columnId]/index/route";
import * as exportCsv from "@/app/api/databases/[id]/export/route";
import * as importCsv from "@/app/api/databases/[id]/import/route";
import * as records from "@/app/api/databases/[id]/records/route";
import * as record from "@/app/api/databases/[id]/records/[recordId]/route";
import * as recordsDelete from "@/app/api/databases/[id]/records/delete/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as template from "@/app/api/databases/[id]/template/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as viewColumn from "@/app/api/views/[viewId]/columns/[columnId]/route";
import * as viewCells from "@/app/api/views/[viewId]/cells/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as formRoute from "@/app/api/views/[viewId]/forms/[formId]/route";
import * as formToken from "@/app/api/views/[viewId]/forms/[formId]/token/route";
import * as formResponses from "@/app/api/views/[viewId]/forms/[formId]/responses/route";
import * as templates from "@/app/api/templates/route";
import * as templateRoute from "@/app/api/templates/[templateId]/route";
import * as runs from "@/app/api/runs/route";
import * as run from "@/app/api/runs/[runId]/route";
import * as runSend from "@/app/api/runs/[runId]/send/route";
import * as providers from "@/app/api/providers/route";
import * as members from "@/app/api/workspaces/members/route";
import * as viewImpact from "@/app/api/views/[viewId]/impact/route";
import * as viewMerge from "@/app/api/views/[viewId]/columns/[columnId]/merge/route";
import { createUser } from "../helpers/auth";
import { MISSING_ID } from "../helpers/ids";
import { seedCustomers } from "../helpers/db";
import { and, call, cond, csvForm, type CallOptions } from "../helpers/http";

type Handler = Parameters<typeof call>[0];

/** The test user's database, with a view, a run, a column and a row to aim at. */
async function fixture() {
  const id = await seedCustomers();
  const v = await call(views.POST, { method: "POST", params: { id }, json: { name: "Pro", filter: and(cond("plan", "equals", "Pro")), sorts: [] } });
  const r = await call(actions.POST, { method: "POST", params: { viewId: v.data.id }, json: { channel: "sms", recipientKey: "phone", body: "hi" } });
  const db = await call(database.GET, { params: { id } });
  const rows = await call(query.POST, { method: "POST", params: { id }, json: {} });
  const vc = await call(viewColumns.POST, { method: "POST", params: { viewId: v.data.id }, json: { name: "Stage", type: "text" } });
  const form = await call(forms.POST, {
    method: "POST",
    params: { viewId: v.data.id },
    json: { name: "Feedback", provider: "other", formUrl: "https://tally.so/r/x", identifierKey: "email" },
  });
  const draft = await call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId: v.data.id }, json: { name: "Later", channel: "sms", recipientKey: "phone", body: "hi" } });
  const tpl = await call(templates.POST, { method: "POST", json: { name: "Hello", channel: "sms", body: "Hi {{full_name}}", subject: null, viewId: v.data.id } });
  return {
    id,
    formId: form.data.id as string,
    draftId: draft.data.id as string,
    templateId: tpl.data.id as string,
    viewId: v.data.id as string,
    runId: r.data.id as string,
    columnId: db.data.columns[0].id as string,
    recordId: rows.data.records[0].id as string,
    viewColumnId: vc.data.id as string,
  };
}

function routes(f: Awaited<ReturnType<typeof fixture>>): [string, Handler, CallOptions][] {
  const { id, viewId, runId, columnId, recordId, viewColumnId, formId, templateId, draftId } = f;
  const json = { method: "POST", json: {} };
  return [
    ["GET database", database.GET, { params: { id } }],
    ["PATCH database", database.PATCH, { method: "PATCH", params: { id }, json: { name: "Hacked" } }],
    ["DELETE database", database.DELETE, { method: "DELETE", params: { id } }],
    ["POST column", columns.POST, { method: "POST", params: { id }, json: { name: "X", type: "text" } }],
    ["PATCH column", column.PATCH, { method: "PATCH", params: { id, columnId }, json: { name: "Hacked" } }],
    ["DELETE column", column.DELETE, { method: "DELETE", params: { id, columnId } }],
    ["PUT column index", columnIndex.PUT, { method: "PUT", params: { id, columnId } }],
    ["DELETE column index", columnIndex.DELETE, { method: "DELETE", params: { id, columnId } }],
    ["GET export", exportCsv.GET, { params: { id } }],
    ["POST import", importCsv.POST, { method: "POST", params: { id }, body: csvForm("Full name,Plan\nEve,Pro\n") }],
    ["POST import skipInvalid", importCsv.POST, { method: "POST", url: "/?skipInvalid=1", params: { id }, body: csvForm("Full name,Plan\nEve,Pro\nX,Gold\n") }],
    ["POST record", records.POST, { method: "POST", params: { id }, json: { data: { full_name: "Eve", plan: "Pro" } } }],
    ["PATCH record", record.PATCH, { method: "PATCH", params: { id, recordId }, json: { data: { full_name: "Hacked" } } }],
    ["DELETE record", record.DELETE, { method: "DELETE", params: { id, recordId } }],
    ["POST records/delete", recordsDelete.POST, { method: "POST", params: { id }, json: { ids: [recordId] } }],
    ["POST query", query.POST, { ...json, params: { id } }],
    ["POST query in a view", query.POST, { method: "POST", params: { id }, json: { viewId } }],
    ["GET template", template.GET, { params: { id } }],
    ["GET views", views.GET, { params: { id } }],
    ["POST view", views.POST, { method: "POST", params: { id }, json: { name: "X", filter: and(), sorts: [] } }],
    ["GET view", view.GET, { params: { viewId } }],
    ["PATCH view", view.PATCH, { method: "PATCH", params: { viewId }, json: { name: "Hacked" } }],
    ["GET view impact", viewImpact.GET, { params: { viewId } }],
    ["GET merge preview", viewMerge.GET, { params: { viewId, columnId: viewColumnId } }],
    ["POST merge", viewMerge.POST, { method: "POST", params: { viewId, columnId: viewColumnId }, json: { force: true } }],
    ["DELETE view", view.DELETE, { method: "DELETE", params: { viewId } }],
    ["POST view column", viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "X", type: "text" } }],
    ["PATCH view column", viewColumn.PATCH, { method: "PATCH", params: { viewId, columnId: viewColumnId }, json: { name: "Hacked" } }],
    ["DELETE view column", viewColumn.DELETE, { method: "DELETE", params: { viewId, columnId: viewColumnId } }],
    ["PUT view cells", viewCells.PUT, { method: "PUT", params: { viewId }, json: { cells: [{ recordId, columnKey: "stage", value: "Hacked" }] } }],
    ["GET forms", forms.GET, { params: { viewId } }],
    ["POST form", forms.POST, { method: "POST", params: { viewId }, json: { name: "X", provider: "other", formUrl: "https://tally.so/r/y", identifierKey: "email" } }],
    ["PATCH form", formRoute.PATCH, { method: "PATCH", params: { viewId, formId }, json: { name: "Hacked" } }],
    ["DELETE form", formRoute.DELETE, { method: "DELETE", params: { viewId, formId } }],
    ["POST form token", formToken.POST, { method: "POST", params: { viewId, formId } }],
    ["POST form responses", formResponses.POST, { method: "POST", url: "/?createColumns=1", params: { viewId, formId }, body: csvForm("Email,Q\nan@example.com,Hacked\n") }],
    ["GET templates of a view", templates.GET, { url: `/?viewId=${viewId}` }],
    ["POST view template", templates.POST, { method: "POST", json: { name: "X", channel: "sms", body: "x", subject: null, viewId } }],
    ["GET template", templateRoute.GET, { params: { templateId } }],
    ["PATCH template", templateRoute.PATCH, { method: "PATCH", params: { templateId }, json: { body: "Hacked" } }],
    ["DELETE template", templateRoute.DELETE, { method: "DELETE", params: { templateId } }],
    ["GET view runs", actions.GET, { params: { viewId } }],
    ["POST action", actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "hi" } }],
    ["GET run", run.GET, { params: { runId } }],
    ["POST save action", actions.POST, { method: "POST", url: "/?save=1", params: { viewId }, json: { name: "X", channel: "sms", recipientKey: "phone", body: "hi" } }],
    ["GET saved actions of a view", actions.GET, { url: "/?status=draft", params: { viewId } }],
    ["PATCH saved action", run.PATCH, { method: "PATCH", params: { runId: draftId }, json: { name: "Hacked", channel: "sms", recipientKey: "phone", body: "hi" } }],
    ["POST send saved action", runSend.POST, { method: "POST", params: { runId: draftId } }],
    ["DELETE saved action", run.DELETE, { method: "DELETE", params: { runId: draftId } }],
  ];
}

/** Checks that nothing of the test user's data changed. */
async function expectUntouched(f: Awaited<ReturnType<typeof fixture>>) {
  const db = await call(database.GET, { params: { id: f.id } });
  expect(db.status).toBe(200);
  expect(db.data.name).toBe("Customers");
  expect(db.data.columns.map((c: { name: string }) => c.name)).toContain("Full name");
  expect(db.data.views.map((v: { name: string }) => v.name)).toEqual(["Pro"]);
  expect(db.data.views[0].columns.map((c: { name: string }) => c.name)).toEqual(["Stage"]);
  const inView = await call(query.POST, { method: "POST", params: { id: f.id }, json: { viewId: f.viewId } });
  expect(inView.data.records.every((r: { viewData: { stage: unknown } }) => r.viewData.stage === null)).toBe(true);
  const rows = await call(query.POST, { method: "POST", params: { id: f.id }, json: {} });
  expect(rows.data.total).toBe(5);
  expect(rows.data.records.map((r: { data: { full_name: string } }) => r.data.full_name)).not.toContain("Hacked");
  expect((await call(runs.GET)).data).toHaveLength(1);
  expect((await call(runs.GET, { url: "/?status=draft" })).data.map((r: { name: string; status: string }) => [r.name, r.status])).toEqual([["Later", "draft"]]);
  expect(db.data.views[0].forms.map((x: { name: string }) => x.name)).toEqual(["Feedback"]);
  const tpls = (await call(templates.GET)).data;
  expect(tpls.map((x: { name: string; body: string }) => [x.name, x.body])).toEqual([["Hello", "Hi {{full_name}}"]]);
}

describe("tenant isolation", () => {
  it("every data route answers 401 when signed out", async () => {
    const f = await fixture();
    for (const [name, h, opts] of routes(f)) {
      const res = await call(h, { ...opts, cookie: null });
      expect(res.status, name).toBe(401);
    }
    for (const h of [dbs.GET, runs.GET, providers.GET, members.GET, templates.GET]) expect((await call(h, { cookie: null })).status).toBe(401);
    await expectUntouched(f);
  });

  it("every route answers 404 for another workspace's ids and changes nothing", async () => {
    const f = await fixture();
    const intruder = await createUser("intruder@example.com");
    for (const [name, h, opts] of routes(f)) {
      // Rebuild multipart bodies: a FormData body can only be read once.
      const o = opts.body ? { ...opts, body: csvForm("Email,Q\nan@example.com,Hacked\n") } : opts;
      const res = await call(h, { ...o, cookie: intruder.cookie });
      expect(res.status, name).toBe(404);
    }
    await expectUntouched(f);
  });

  it("every route answers 400 for an id that isn't a UUID (old integer ids too) and 404 for one that doesn't exist", async () => {
    const f = await fixture();
    for (const [name, h, opts] of routes(f)) {
      for (const key of Object.keys(opts.params ?? {})) {
        for (const [bad, status] of [["1", 400], ["abc", 400], [`${f.id}x`, 400], [MISSING_ID, 404]] as const) {
          const o = opts.body ? { ...opts, body: csvForm("Email,Q\nan@example.com,Hacked\n") } : opts;
          const res = await call(h, { ...o, params: { ...o.params, [key]: bad } });
          // Deleting a row is idempotent: a row id that isn't there is already deleted (the database is still checked).
          const expected = name === "DELETE record" && key === "recordId" && bad === MISSING_ID ? 204 : status;
          expect(res.status, `${name} with ${key}=${bad}`).toBe(expected);
        }
      }
    }
    await expectUntouched(f);
  });

  it("lists only the caller's own workspace", async () => {
    await fixture();
    const intruder = await createUser("intruder@example.com");
    await seedCustomers({ workspaceId: intruder.workspaceId });
    const mine = await call(dbs.GET);
    const theirs = await call(dbs.GET, { cookie: intruder.cookie });
    expect(mine.data).toHaveLength(1);
    expect(theirs.data).toHaveLength(1);
    expect(mine.data[0].id).not.toBe(theirs.data[0].id);
    expect((await call(runs.GET, { cookie: intruder.cookie })).data).toEqual([]);
    expect((await call(runs.GET, { url: "/?status=draft", cookie: intruder.cookie })).data).toEqual([]);
    expect((await call(templates.GET, { cookie: intruder.cookie })).data).toEqual([]);
    expect((await call(members.GET, { cookie: intruder.cookie })).data.map((m: { email: string }) => m.email)).toEqual(["intruder@example.com"]);
  });

  it("puts new databases and runs in the caller's workspace", async () => {
    const intruder = await createUser("intruder@example.com");
    const created = await call(dbs.POST, {
      method: "POST",
      json: { name: "Theirs", columns: [{ name: "Phone", type: "phone" }] },
      cookie: intruder.cookie,
    });
    expect(created.status).toBe(201);
    expect((await call(dbs.GET)).data).toEqual([]);
    expect((await call(database.GET, { params: { id: created.data.id } })).status).toBe(404);
  });
});

describe("cross-site requests", () => {
  it("refuses writes from another origin", async () => {
    const res = await call(dbs.POST, {
      method: "POST",
      json: { name: "X", columns: [{ name: "A", type: "text" }] },
      headers: { origin: "https://evil.example", "x-forwarded-host": "test.local" },
    });
    expect(res.status).toBe(403);
    const fetchMeta = await call(dbs.POST, {
      method: "POST",
      json: { name: "X", columns: [{ name: "A", type: "text" }] },
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(fetchMeta.status).toBe(403);
    expect((await call(dbs.GET)).data).toEqual([]);
  });

  it("allows same-origin writes and cross-origin reads", async () => {
    const res = await call(dbs.POST, {
      method: "POST",
      json: { name: "X", columns: [{ name: "A", type: "text" }] },
      headers: { origin: "http://test.local", "x-forwarded-host": "test.local", "sec-fetch-site": "same-origin" },
    });
    expect(res.status).toBe(201);
    expect((await call(dbs.GET, { headers: { origin: "https://evil.example" } })).status).toBe(200);
  });
});
