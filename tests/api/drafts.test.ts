import { afterEach, describe, expect, it, vi } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as records from "@/app/api/databases/[id]/records/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as templates from "@/app/api/templates/route";
import * as templateRoute from "@/app/api/templates/[templateId]/route";
import * as runs from "@/app/api/runs/route";
import * as run from "@/app/api/runs/[runId]/route";
import * as send from "@/app/api/runs/[runId]/send/route";
import { mockProvider } from "@/lib/actions/providers/mock";
import { runActionJob } from "@/lib/actions/runner";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

afterEach(() => vi.restoreAllMocks());

/** Customers with a "Pro" view: An Nguyen and Dung Pham have Pro and a phone. */
async function setup() {
  const id = await seedCustomers();
  const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "Pro", filter: and(cond("plan", "equals", "Pro")), sorts: [] } })).data
    .id as string;
  return { id, viewId };
}
const SMS = { channel: "sms", recipientKey: "phone", body: "Hi {{full_name}}" };
const save = (viewId: string, json: object = {}) => call(actions.POST, { method: "POST", url: "/?save=1", params: { viewId }, json: { ...SMS, name: "Later", ...json } });
const sendDraft = (runId: string) => call(send.POST, { method: "POST", params: { runId } });

describe("saved actions", () => {
  it("Save stores the action without sending anything", async () => {
    const { viewId } = await setup();
    const spy = vi.spyOn(mockProvider, "send");
    const res = await save(viewId, { body: "Hi {{not_yet_a_column}}" }); // placeholders are checked on send
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ name: "Later", status: "draft", total: 0, sent: 0, provider: "" });
    expect(res.data.config).not.toHaveProperty("forms");
    expect(spy).not.toHaveBeenCalled();
    // Sent lists leave drafts out; ?status=draft lists them.
    expect((await call(runs.GET)).data).toEqual([]);
    expect((await call(runs.GET, { url: "/?status=draft" })).data.map((r: { name: string }) => r.name)).toEqual(["Later"]);
    expect((await call(actions.GET, { params: { viewId } })).data).toEqual([]);
    expect((await call(actions.GET, { url: "/?status=draft", params: { viewId } })).data).toHaveLength(1);
    // The worker leaves a draft alone.
    await runActionJob(res.data.id);
    expect((await call(run.GET, { params: { runId: res.data.id } })).data.run.status).toBe("draft");
    expect(spy).not.toHaveBeenCalled();
  });

  it("needs a name and a valid recipient column to save", async () => {
    const { viewId } = await setup();
    expect((await save(viewId, { name: "  " })).data.error).toBe("Give the action a name");
    expect((await save(viewId, { recipientKey: "nope" })).data.error).toBe("Recipient column not found");
    expect((await save(viewId, { recipientKey: "email" })).status).toBe(400);
  });

  it("edits a draft, then sends it once to the rows the view matches when it is sent", async () => {
    const { id, viewId } = await setup();
    const draft = (await save(viewId)).data;
    const edited = await call(run.PATCH, { method: "PATCH", params: { runId: draft.id }, json: { ...SMS, name: "Pro hello", body: "Hello {{full_name}}" } });
    expect(edited.data).toMatchObject({ name: "Pro hello", status: "draft", config: { body: "Hello {{full_name}}" } });
    expect((await call(run.PATCH, { method: "PATCH", params: { runId: draft.id }, json: { ...SMS, channel: "whatsapp", name: "x" } })).status).toBe(400);
    // A new Pro customer added after saving is included; the view is read at send time.
    await call(records.POST, { method: "POST", params: { id }, json: { data: { full_name: "Hoa Mai", plan: "Pro", phone: "+84903333333" } } });
    const spy = vi.spyOn(mockProvider, "send");
    const sent = await sendDraft(draft.id);
    expect(sent.status).toBe(200);
    expect(sent.data).toMatchObject({ id: draft.id, name: "Pro hello", status: "completed", provider: "mock", sent: 3 });
    expect(spy.mock.calls.map((c) => c[0].body).sort()).toEqual(["Hello An Nguyen", "Hello Dung Pham", "Hello Hoa Mai"]);
    expect((await call(runs.GET)).data.map((r: { id: string }) => r.id)).toEqual([draft.id]);
    expect((await call(runs.GET, { url: "/?status=draft" })).data).toEqual([]);
    // Sent: it can't be sent, edited or deleted again.
    expect((await sendDraft(draft.id)).status).toBe(409);
    expect((await call(run.PATCH, { method: "PATCH", params: { runId: draft.id }, json: { ...SMS, name: "x" } })).status).toBe(409);
    expect((await call(run.DELETE, { method: "DELETE", params: { runId: draft.id } })).status).toBe(409);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("sends only once when two sends race", async () => {
    const { viewId } = await setup();
    const draft = (await save(viewId)).data;
    const spy = vi.spyOn(mockProvider, "send");
    const results = await Promise.all([sendDraft(draft.id), sendDraft(draft.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(spy).toHaveBeenCalledTimes(2); // An and Dung, once each
  });

  it("checks the message fully on send", async () => {
    const { viewId } = await setup();
    const draft = (await save(viewId, { body: "Hi {{nope}}" })).data;
    const res = await sendDraft(draft.id);
    expect(res.status).toBe(400);
    expect(res.data.error).toBe("Unknown placeholder(s): {{nope}}");
    expect((await call(run.GET, { params: { runId: draft.id } })).data.run.status).toBe("draft");
  });

  it("keeps its own message when its template is deleted, and goes away with its view", async () => {
    const { viewId } = await setup();
    const tpl = (await call(templates.POST, { method: "POST", json: { name: "T", channel: "sms", subject: null, body: "Hi {{full_name}}", viewId } })).data;
    const draft = (await save(viewId, { templateId: tpl.id })).data;
    expect(draft).toMatchObject({ templateId: tpl.id, templateName: "T" });
    await call(templateRoute.DELETE, { method: "DELETE", params: { templateId: tpl.id } });
    expect((await call(run.GET, { params: { runId: draft.id } })).data.run).toMatchObject({ templateId: null, config: { body: "Hi {{full_name}}" } });
    // Deleting the view deletes its saved and its sent actions.
    await call(actions.POST, { method: "POST", params: { viewId }, json: { ...SMS, name: "Sent one" } });
    await call(view.DELETE, { method: "DELETE", params: { viewId } });
    expect((await call(runs.GET, { url: "/?status=draft" })).data).toEqual([]);
    expect((await call(runs.GET)).data).toEqual([]);
  });

  it("deletes a draft", async () => {
    const { viewId } = await setup();
    const draft = (await save(viewId)).data;
    expect((await call(run.DELETE, { method: "DELETE", params: { runId: draft.id } })).status).toBe(204);
    expect((await call(run.GET, { params: { runId: draft.id } })).status).toBe(404);
  });
});
