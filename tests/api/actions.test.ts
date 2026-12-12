import { afterEach, describe, expect, it, vi } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as views from "@/app/api/databases/[id]/views/route";
import * as actions from "@/app/api/views/[viewId]/actions/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as runs from "@/app/api/runs/route";
import * as run from "@/app/api/runs/[runId]/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as providers from "@/app/api/providers/route";
import { mockProvider } from "@/lib/actions/providers/mock";
import { INLINE_LIMIT, inlineLimit, runActionJob } from "@/lib/actions/runner";
import { db } from "@/lib/db";
import { actionMessages } from "@/db/schema";
import { insertRecords } from "@/lib/repo";
import { runPendingJobs } from "@/lib/worker";
import { and, call, cond } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function seedView(filter = and(cond("plan", "is_any_of", ["Pro", "Enterprise"]))) {
  const id = await seedCustomers();
  const v = await call(views.POST, { method: "POST", params: { id }, json: { name: "Paid", filter, sorts: [] } });
  return { id, viewId: v.data.id as string };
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
    expect((await call(actions.POST, { method: "POST", params: { viewId: MISSING_ID }, json: EMAIL })).status).toBe(404);
  });
});

describe("rich-text email", () => {
  it("sends an HTML body with its text version, escapes row values and keeps the HTML in the outbox", async () => {
    const { viewId } = await seedView();
    const send = vi.spyOn(mockProvider, "send");
    const body = `<p>Hi <strong>{{full_name}}</strong>,</p><ul><li><p>Plan: {{plan}}</p></li></ul><p><a href="https://x.test/?p={{plan}}">Open</a></p><script>alert(1)</script>`;
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { ...EMAIL, body } });
    expect(res.status).toBe(201);
    expect(res.data.config.body).not.toContain("<script>"); // stored sanitized
    expect(send).toHaveBeenCalledWith({
      channel: "email",
      to: "an@example.com",
      subject: "Hi An Nguyen",
      html: `<p>Hi <strong>An Nguyen</strong>,</p><ul><li><p>Plan: Pro</p></li></ul><p><a href="https://x.test/?p=Pro" target="_blank" rel="noopener noreferrer">Open</a></p>`,
      body: "Hi An Nguyen,\n\n- Plan: Pro\n\nOpen (https://x.test/?p=Pro)",
    });
    const detail = await call(run.GET, { params: { runId: res.data.id } });
    expect(detail.data.messages[0].body).toBe(send.mock.calls[0][0].html);
  });

  it("escapes markup in row values", async () => {
    const { id, viewId } = await seedView();
    await insertRecords(id, [{ full_name: "<img src=x onerror=alert(1)>", email: "x@example.com", plan: "Pro" }]);
    const send = vi.spyOn(mockProvider, "send");
    await call(actions.POST, { method: "POST", params: { viewId }, json: { ...EMAIL, body: "<p>Hi {{full_name}}</p>" } });
    const html = send.mock.calls.map((c) => c[0].html).find((h) => h?.includes("img"));
    expect(html).toBe("<p>Hi &lt;img src=x onerror=alert(1)&gt;</p>");
  });

  it("refuses an empty rich-text body", async () => {
    const { viewId } = await seedView();
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: { ...EMAIL, body: "<p></p>" } });
    expect(res.status).toBe(400);
    expect(res.data.error).toBe("Message is required");
  });

  it("leaves SMS bodies as plain text", async () => {
    const { viewId } = await seedView();
    const send = vi.spyOn(mockProvider, "send");
    await call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "<p>{{plan}} & more</p>" } });
    expect(send.mock.calls[0][0]).toEqual({ channel: "sms", to: "+84901111111", body: "<p>Pro & more</p>" });
  });
});

describe("outbox", () => {
  it("lists runs newest first, filters by view, and deletes them with the view", async () => {
    const { id, viewId } = await seedView();
    await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });
    await call(actions.POST, { method: "POST", params: { viewId }, json: { channel: "sms", recipientKey: "phone", body: "hi" } });

    const all = await call(runs.GET, { url: `/?databaseId=${id}` });
    expect(all.data.map((r: { channel: string }) => r.channel)).toEqual(["sms", "email"]);
    expect((await call(actions.GET, { params: { viewId } })).data).toHaveLength(2);

    await call(view.DELETE, { method: "DELETE", params: { viewId } });
    expect((await call(runs.GET)).data).toEqual([]);
  });

  it("returns 404 for an unknown run", async () => {
    expect((await call(run.GET, { params: { runId: MISSING_ID } })).status).toBe(404);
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

describe("large runs", () => {
  async function bigView() {
    const { id, viewId } = await seedView(and(cond("plan", "equals", "Free")));
    await insertRecords(
      id,
      Array.from({ length: INLINE_LIMIT + 50 }, (_, i) => ({ full_name: `Bulk ${i}`, email: `bulk${i}@example.com`, plan: "Free" })),
    );
    return { id, viewId };
  }
  const EMAIL_RUN = { channel: "email", recipientKey: "email", subject: "Hi {{full_name}}", body: "Hello", dedupe: true };

  it("queues a run bigger than the inline limit and finishes it in the background", async () => {
    const { viewId } = await bigView();
    const send = vi.spyOn(mockProvider, "send");
    const started = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL_RUN });
    expect(started.status).toBe(201);
    expect(started.data).toMatchObject({ status: "queued", total: 0 });
    expect(send).not.toHaveBeenCalled();

    expect(await runPendingJobs()).toBe(1);
    const done = await call(run.GET, { params: { runId: started.data.id } });
    // 551 Free rows: 1 seeded (Binh, bin@) + 550 bulk
    expect(done.data.run).toMatchObject({ status: "completed", total: INLINE_LIMIT + 51, sent: INLINE_LIMIT + 51 });
    expect(done.data.run.finishedAt).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(INLINE_LIMIT + 51);
  });

  it("queues even a small run when ACTIONS_INLINE_LIMIT=0, and the worker sends it", async () => {
    vi.stubEnv("ACTIONS_INLINE_LIMIT", "0");
    const { viewId } = await seedView();
    const send = vi.spyOn(mockProvider, "send");
    const started = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });
    expect(started.data).toMatchObject({ status: "queued", total: 0 });
    expect(send).not.toHaveBeenCalled();
    await runPendingJobs(10, 4);
    expect((await call(run.GET, { params: { runId: started.data.id } })).data.run).toMatchObject({ status: "completed", sent: 2, skipped: 2 });
  });

  it.each([
    [undefined, INLINE_LIMIT],
    ["", INLINE_LIMIT],
    ["0", 0],
    ["50", 50],
    ["-1", INLINE_LIMIT],
    ["x", INLINE_LIMIT],
  ])("ACTIONS_INLINE_LIMIT=%j -> %i", (value, expected) => {
    expect(inlineLimit(value)).toBe(expected);
  });

  it("runs a small view inline, so the response already has the result", async () => {
    const { viewId } = await seedView();
    const res = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL });
    expect(res.data.status).toBe("completed");
    expect(await runPendingJobs()).toBe(0);
  });

  it("uses the filter the view had when the run started", async () => {
    const { viewId } = await bigView();
    const started = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL_RUN });
    await call(view.PATCH, { method: "PATCH", params: { viewId }, json: { filter: and(cond("plan", "equals", "Enterprise")) } });
    await runPendingJobs();
    expect((await call(run.GET, { params: { runId: started.data.id } })).data.run.total).toBe(INLINE_LIMIT + 51);
  });

  it("resumes after a crash: rows a previous attempt already saved are not messaged again", async () => {
    const { viewId } = await bigView();
    const started = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL_RUN });
    const runId = started.data.id;
    const all = await call(query.POST, { method: "POST", params: { id: started.data.databaseId }, json: { filter: and(cond("plan", "equals", "Free")), pageSize: 500 } });
    const done = all.data.records.slice(0, 100);
    await db().insert(actionMessages).values(
      done.map((r: { id: string; data: { email: string } }) => ({ runId, recordId: r.id, recipient: r.data.email, status: "sent" as const, body: "Hello" })),
    );
    const send = vi.spyOn(mockProvider, "send");
    await runPendingJobs();
    expect(send).toHaveBeenCalledTimes(INLINE_LIMIT + 51 - 100);
    const final = (await call(run.GET, { params: { runId } })).data.run;
    expect(final).toMatchObject({ status: "completed", total: INLINE_LIMIT + 51, sent: INLINE_LIMIT + 51 });
  });

  it("marks the run failed when the last attempt fails", async () => {
    const { viewId } = await bigView();
    const started = await call(actions.POST, { method: "POST", params: { viewId }, json: EMAIL_RUN });
    vi.stubEnv("EMAIL_PROVIDER", "gone"); // provider disappears before the worker picks the job up
    await expect(runActionJob(started.data.id, { attempts: 3, maxAttempts: 3 })).rejects.toThrow();
    expect((await call(run.GET, { params: { runId: started.data.id } })).data.run.status).toBe("failed");
  });
});
