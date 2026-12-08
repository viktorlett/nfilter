import { afterEach, describe, expect, it, vi } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as runs from "@/app/api/runs/route";
import * as run from "@/app/api/runs/[runId]/route";
import * as providers from "@/app/api/providers/route";
import { mockProvider } from "@/lib/actions/providers/mock";
import { and, call, cond } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function seedView(filter = and(cond("plan", "is_any_of", ["Pro", "Enterprise"]))) {
  const id = await seedCustomers();
  const v = await call(views.POST, { method: "POST", params: { id }, json: { name: "Paid", filter, sorts: [] } });
  return { id, viewId: v.data.id as number };
}

const EMAIL = { channel: "email", recipientKey: "email", subject: "Hi {{full_name}}", body: "Your plan is {{plan}}" };

describe("POST /api/views/:viewId/actions", () => {
  it("sends an email to every row of the view, skipping empty and duplicate recipients", async () => {
    const { viewId } = await seedView();
    const send = vi.spyOn(mockProvider, "send");
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });

    // Paid rows: An (an@), Chi (no email), Dung (dung@), Giang (an@ again -> duplicate)
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ channel: "email", provider: "mock", status: "completed", total: 4, sent: 2, skipped: 2, failed: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({ channel: "email", to: "an@example.com", subject: "Hi An Nguyen", body: "Your plan is Pro" });

    const detail = await call(run.GET, { params: { runId: res.data.id } });
    expect(detail.data.messages.map((m: { status: string; error: string | null }) => [m.status, m.error])).toEqual([
      ["sent", null],
      ["skipped", "No Email"],
      ["sent", null],
      ["skipped", "Duplicate recipient"],
    ]);
  });

  it("sends to duplicates when dedupe is off", async () => {
    const { viewId } = await seedView();
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { ...EMAIL, dedupe: false } });
    expect(res.data).toMatchObject({ sent: 3, skipped: 1 });
  });

  it("sends SMS and WhatsApp to a phone column", async () => {
    const { viewId } = await seedView();
    for (const channel of ["sms", "whatsapp"]) {
      const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { channel, recipientKey: "phone", body: "Xin chao {{full_name}}" } });
      expect(res.status).toBe(201);
      // All four paid rows have a phone number.
      expect(res.data).toMatchObject({ channel, sent: 4, skipped: 0 });
    }
  });

  it("records provider failures per message", async () => {
    const { viewId } = await seedView();
    vi.spyOn(mockProvider, "send")
      .mockResolvedValueOnce({ ok: false, error: "rejected by provider" })
      .mockRejectedValueOnce(new Error("network down"));
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { ...EMAIL, dedupe: false } });
    expect(res.data).toMatchObject({ sent: 1, failed: 2, skipped: 1 });
    const detail = await call(run.GET, { params: { runId: res.data.id } });
    expect(detail.data.messages.filter((m: { status: string }) => m.status === "failed").map((m: { error: string }) => m.error)).toEqual([
      "rejected by provider",
      "network down",
    ]);
  });

  it.each([
    [{ ...EMAIL, recipientKey: "phone" }, /can't receive email/],
    [{ channel: "sms", recipientKey: "email", body: "x" }, /can't receive sms/],
    [{ ...EMAIL, subject: "" }, /subject is required/],
    [{ ...EMAIL, body: "Hi {{nope}}" }, /Unknown placeholder\(s\): \{\{nope\}\}/],
    [{ ...EMAIL, recipientKey: "zzz" }, /Recipient column not found/],
    [{ ...EMAIL, body: "" }, /Message is required/],
  ])("rejects invalid action config %#", async (json, message) => {
    const { viewId } = await seedView();
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(message);
  });

  it("refuses to run when the channel's provider is not registered", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "sendgrid");
    const { viewId } = await seedView();
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(/not a registered provider/);
  });

  it("returns 404 for a missing view", async () => {
    await seedCustomers();
    expect((await call(actions.POST, { method: "POST", params: { viewId: 999 }, json: EMAIL })).status).toBe(404);
  });
});

describe("outbox", () => {
  it("lists runs newest first, filters by view, and keeps runs after the view is deleted", async () => {
    const { id, viewId } = await seedView();
    await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });
    await call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "hi" } });

    const all = await call(runs.GET, { url: `/?databaseId=${id}` });
    expect(all.data.map((r: { channel: string }) => r.channel)).toEqual(["sms", "email"]);
    expect((await call(actions.GET, { params: { viewId } })).data).toHaveLength(2);

    await call(view.DELETE, { method: "DELETE", params: { viewId } });
    const after = await call(runs.GET);
    expect(after.data).toHaveLength(2);
    expect(after.data[0]).toMatchObject({ viewId: null, viewName: null, databaseName: "Customers" });
  });

  it("returns 400 for an unknown run", async () => {
    expect((await call(run.GET, { params: { runId: 12345 } })).status).toBe(400);
  });
});

describe("GET /api/providers", () => {
  it("reports the provider for each channel", async () => {
    const res = await call(providers.GET);
    expect(res.data).toEqual({
      email: { provider: "mock", ready: true, error: null },
      sms: { provider: "mock", ready: true, error: null },
      whatsapp: { provider: "mock", ready: true, error: null },
    });
  });
});
