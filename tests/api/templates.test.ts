import { afterEach, describe, expect, it, vi } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as forms from "@/app/api/views/[viewId]/forms/route";
import * as templates from "@/app/api/templates/route";
import * as templateRoute from "@/app/api/templates/[templateId]/route";
import * as formRoute from "@/app/api/views/[viewId]/forms/[formId]/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as runs from "@/app/api/runs/route";
import * as run from "@/app/api/runs/[runId]/route";
import { mockProvider } from "@/lib/actions/providers/mock";
import { createUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { and, call, cond } from "../helpers/http";

afterEach(() => vi.restoreAllMocks());

async function setup() {
  const id = await seedCustomers();
  const mk = async (name: string) => (await call(views.POST, { method: "POST", params: { id }, json: { name, filter: and(), sorts: [] } })).data.id as string;
  return { id, viewId: await mk("Paid"), otherViewId: await mk("Free") };
}
const create = (json: object) =>
  call(templates.POST, { method: "POST", json: { name: "Welcome", channel: "email", subject: "Hi {{full_name}}", body: "Hello {{full_name}}", ...json } });
const names = async (url = "/") => (await call(templates.GET, { url })).data.map((t: { name: string }) => t.name);

describe("message templates", () => {
  it("creates workspace and view templates and lists them by scope", async () => {
    const { viewId, otherViewId } = await setup();
    const ws = await create({});
    expect(ws.status).toBe(201);
    expect(ws.data).toMatchObject({ name: "Welcome", channel: "email", subject: "Hi {{full_name}}", viewId: null, viewName: null });
    const vt = await create({ name: "Paid only", viewId, channel: "sms", subject: null, body: "Yo" });
    expect(vt.data).toMatchObject({ viewId, viewName: "Paid", channel: "sms", subject: null });
    await create({ name: "Free only", viewId: otherViewId });
    expect(await names()).toEqual(["Free only", "Paid only", "Welcome"]);
    expect(await names(`/?viewId=${viewId}`)).toEqual(["Paid only", "Welcome"]);
    expect((await call(templateRoute.GET, { params: { templateId: vt.data.id } })).data.name).toBe("Paid only");
  });

  it("validates subject, size, names per scope and placeholders of a view template", async () => {
    const { viewId } = await setup();
    expect((await create({ subject: "" })).status).toBe(400); // email needs a subject
    expect((await create({ body: "x".repeat(20_001) })).status).toBe(400);
    expect((await create({ name: "" })).status).toBe(400);
    await create({});
    expect((await create({ name: "welcome" })).data.error).toMatch(/already exists in this workspace/);
    expect((await create({ viewId })).status).toBe(201); // same name, other scope
    expect((await create({ viewId })).data.error).toMatch(/already exists for this view/);
    const bad = await create({ name: "Bad", viewId, body: "{{nope}} {{form_link}}" });
    expect(bad.status).toBe(400);
    expect(bad.data.error).toBe("Unknown placeholder(s): {{nope}}, {{form_link}}");
    // Workspace templates can't be checked until they are used on a view.
    expect((await create({ name: "Loose", body: "{{nope}}" })).status).toBe(201);
  });

  it("stores rich-text email bodies sanitized and refuses empty ones", async () => {
    await setup();
    const res = await create({ body: `<p onclick="x()">Hello <em>{{full_name}}</em></p><script>alert(1)</script>` });
    expect(res.status).toBe(201);
    expect(res.data.body).toBe("<p>Hello <em>{{full_name}}</em></p>");
    const upd = await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: res.data.id }, json: { body: `<p><a href="javascript:x">Go</a></p>` } });
    expect(upd.data.body).toBe(`<p><a target="_blank" rel="noopener noreferrer">Go</a></p>`);
    expect((await create({ name: "Empty", body: "<p></p>" })).data.error).toBe("Message is required");
    const empty = await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: res.data.id }, json: { body: "<p><br></p>" } });
    expect(empty.status).toBe(400);
  });

  it("accepts view columns and form links in a view template", async () => {
    const { viewId } = await setup();
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Stage", type: "text" } });
    await call(forms.POST, { method: "POST", params: { viewId }, json: { name: "Survey", provider: "other", formUrl: "https://tally.so/r/x", identifierKey: "email" } });
    const res = await create({ viewId, body: "{{stage}} {{form_link}} {{form_link:survey}}" });
    expect(res.status).toBe(201);
  });

  it("updates and deletes; a view's templates go with the view", async () => {
    const { viewId } = await setup();
    const t = (await create({ viewId })).data;
    const upd = await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: t.id }, json: { name: "Renamed", body: "New {{email}}" } });
    expect(upd.data).toMatchObject({ name: "Renamed", body: "New {{email}}", subject: "Hi {{full_name}}" });
    expect((await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: t.id }, json: { subject: "" } })).status).toBe(400);
    expect((await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: t.id }, json: { body: "{{nope}}" } })).status).toBe(400);
    const ws = (await create({})).data;
    expect((await call(templateRoute.DELETE, { method: "DELETE", params: { templateId: ws.id } })).status).toBe(204);
    expect((await call(templateRoute.GET, { params: { templateId: ws.id } })).status).toBe(404);
    await call(view.DELETE, { method: "DELETE", params: { viewId } });
    expect(await names()).toEqual([]);
  });

  it("refuses a view that doesn't exist", async () => {
    await setup();
    expect((await create({ viewId: MISSING_ID })).status).toBe(404);
  });
});

describe("templates linked to a form", () => {
  const linkForm = (viewId: string, name = "Survey") =>
    call(forms.POST, { method: "POST", params: { viewId }, json: { name, provider: "other", formUrl: `https://tally.so/r/${name}`, identifierKey: "email" } });

  it("links a form of its own view, shows it, and loses the link when the form is deleted", async () => {
    const { viewId } = await setup();
    const form = (await linkForm(viewId)).data;
    const tpl = await create({ viewId, formId: form.id, body: "Tell us: {{form_link}}" });
    expect(tpl.status).toBe(201);
    expect(tpl.data).toMatchObject({ formId: form.id, formName: "Survey" });
    expect((await call(templates.GET)).data[0]).toMatchObject({ formId: form.id, formName: "Survey" });
    const unlinked = await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: tpl.data.id }, json: { formId: null } });
    expect(unlinked.data).toMatchObject({ formId: null, formName: null });
    await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: tpl.data.id }, json: { formId: form.id } });
    await call(formRoute.DELETE, { method: "DELETE", params: { viewId, formId: form.id } });
    expect((await call(templateRoute.GET, { params: { templateId: tpl.data.id } })).data).toMatchObject({ formId: null, formName: null });
  });

  it("refuses another view's form, and a form on a workspace template", async () => {
    const { viewId, otherViewId } = await setup();
    const other = (await linkForm(otherViewId, "Other")).data;
    const mine = (await linkForm(viewId)).data;
    expect((await create({ viewId, formId: other.id })).data.error).toBe("That form isn't linked to this view");
    expect((await create({ formId: mine.id })).data.error).toBe("Only a template saved for a view can link a form");
    const ws = (await create({ name: "Loose" })).data;
    expect((await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: ws.id }, json: { formId: mine.id } })).status).toBe(400);
    const vt = (await create({ name: "Mine", viewId })).data;
    expect((await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: vt.id }, json: { formId: other.id } })).status).toBe(400);
    expect((await call(templateRoute.PATCH, { method: "PATCH", params: { templateId: vt.id }, json: { formId: MISSING_ID } })).status).toBe(400);
  });
});

describe("named actions from a template", () => {
  it("saves the name and template on the run, and the outbox lists them", async () => {
    const { viewId } = await setup();
    const tpl = (await create({ viewId, channel: "sms", subject: null, name: "Hello SMS", body: "Hi {{full_name}}" })).data;
    const start = (json: object) => call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "Hi {{full_name}}", ...json } });
    const named = await start({ name: "  December hello  ", templateId: tpl.id });
    expect(named.status).toBe(201);
    expect(named.data).toMatchObject({ name: "December hello", templateId: tpl.id, templateName: "Hello SMS" });
    expect((await start({ templateId: tpl.id })).data.name).toBe("Hello SMS"); // no name: the template's
    expect((await start({})).data).toMatchObject({ name: "SMS to Paid", templateId: null, templateName: null });
    expect((await call(runs.GET)).data.map((r: { name: string }) => r.name)).toEqual(["SMS to Paid", "Hello SMS", "December hello"]);
    expect((await call(run.GET, { params: { runId: named.data.id } })).data.run).toMatchObject({ name: "December hello", templateName: "Hello SMS" });
    // Deleting the template keeps the run, its name and its messages.
    await call(templateRoute.DELETE, { method: "DELETE", params: { templateId: tpl.id } });
    expect((await call(run.GET, { params: { runId: named.data.id } })).data.run).toMatchObject({ name: "December hello", templateId: null, templateName: null });
    expect((await start({ name: "x".repeat(192) })).status).toBe(400);
  });

  it("refuses a template of another view, channel or workspace", async () => {
    const { viewId, otherViewId } = await setup();
    const other = (await create({ viewId: otherViewId, channel: "sms", subject: null, body: "x" })).data;
    const email = (await create({ name: "Mail", viewId })).data;
    const start = (templateId: string) => call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "x", templateId } });
    expect((await start(other.id)).data.error).toBe("That template belongs to another view");
    expect((await start(email.id)).data.error).toBe("That template is for Email, not SMS");
    expect((await start(MISSING_ID)).status).toBe(404);
    // Another workspace can't use this workspace's template, even on its own view.
    const intruder = await createUser("intruder@example.com");
    const theirDb = await seedCustomers({ workspaceId: intruder.workspaceId });
    const theirView = (await call(views.POST, { method: "POST", params: { id: theirDb }, json: { name: "Mine", filter: and(), sorts: [] }, cookie: intruder.cookie })).data.id;
    const ws = (await create({ name: "Shared?", channel: "sms", subject: null, body: "x" })).data;
    const stolen = await call(actions.POST, {
      method: "POST",
      params: { viewId: theirView },
      json: { channel: "sms", recipientKey: "phone", body: "x", templateId: ws.id },
      cookie: intruder.cookie,
    });
    expect(stolen.status).toBe(404);
    const theirForm = await call(templates.POST, { method: "POST", json: { name: "T", channel: "sms", body: "x", viewId, formId: MISSING_ID }, cookie: intruder.cookie });
    expect(theirForm.status).toBe(404);
    expect((await call(runs.GET)).data).toEqual([]);
  });

  it("points {{form_link}} at the template's form", async () => {
    const { viewId } = await setup();
    const form = (await call(forms.POST, { method: "POST", params: { viewId }, json: { name: "Survey", provider: "other", formUrl: "https://tally.so/r/survey", identifierKey: "email" } })).data;
    const tpl = (await create({ viewId, formId: form.id, channel: "sms", subject: null, name: "Ask", body: "{{form_link}}" })).data;
    await call(view.PATCH, { method: "PATCH", params: { viewId }, json: { filter: and(cond("full_name", "equals", "An Nguyen")) } });
    const send = vi.spyOn(mockProvider, "send");
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "{{form_link}}", templateId: tpl.id, name: "Ask An" } });
    expect(res.status).toBe(201);
    expect(send.mock.calls[0][0].body).toBe("https://tally.so/r/survey");
    expect(res.data.config.forms).toEqual([{ key: "survey", provider: "other", formUrl: "https://tally.so/r/survey", prefill: {} }]);
  });
});
