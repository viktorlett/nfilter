import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildMail, createSmtpProvider, smtpConfig } from "@/lib/actions/providers/smtp";

const SMTP_ENV = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "SMTP_REPLY_TO"];

function configure(env: Record<string, string> = {}) {
  for (const name of SMTP_ENV) vi.stubEnv(name, "");
  vi.stubEnv("SMTP_HOST", "smtp.example.com");
  vi.stubEnv("SMTP_FROM", "Acme <news@acme.test>");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

beforeEach(() => configure());
afterEach(() => vi.unstubAllEnvs());

describe("smtpConfig", () => {
  it("needs a host and a sender", () => {
    configure({ SMTP_HOST: "", SMTP_FROM: "" });
    expect(smtpConfig()).toEqual({ config: null, error: "set SMTP_HOST and SMTP_FROM" });
    configure({ SMTP_FROM: "" });
    expect(smtpConfig().error).toBe("set SMTP_FROM");
  });

  it("defaults to port 587 with STARTTLS and no login", () => {
    expect(smtpConfig().config).toEqual({ host: "smtp.example.com", port: 587, secure: false, user: null, pass: null, from: "Acme <news@acme.test>", replyTo: null });
  });

  it("uses implicit TLS on port 465 unless SMTP_SECURE says otherwise", () => {
    configure({ SMTP_PORT: "465" });
    expect(smtpConfig().config?.secure).toBe(true);
    configure({ SMTP_PORT: "465", SMTP_SECURE: "false" });
    expect(smtpConfig().config?.secure).toBe(false);
    configure({ SMTP_PORT: "2525", SMTP_SECURE: "TRUE" });
    expect(smtpConfig().config).toMatchObject({ port: 2525, secure: true });
  });

  it("rejects a bad port and a half-set login", () => {
    configure({ SMTP_PORT: "abc" });
    expect(smtpConfig().error).toMatch(/SMTP_PORT/);
    configure({ SMTP_PORT: "70000" });
    expect(smtpConfig().error).toMatch(/SMTP_PORT/);
    configure({ SMTP_USER: "me" });
    expect(smtpConfig().error).toMatch(/SMTP_USER and SMTP_PASS/);
  });
});

describe("buildMail", () => {
  const cfg = { from: "Acme <news@acme.test>", replyTo: null };

  it("sends an HTML part and its text version", () => {
    const mail = buildMail({ channel: "email", to: "a@b.com", subject: "Hi", body: "Hi Ann", html: "<p>Hi <strong>Ann</strong></p>" }, cfg);
    expect(mail).toEqual({ from: cfg.from, to: "a@b.com", subject: "Hi", text: "Hi Ann", html: "<p>Hi <strong>Ann</strong></p>" });
  });

  it("makes HTML from a plain-text body and text from an HTML body", () => {
    expect(buildMail({ channel: "email", to: "a@b.com", body: "Hi\nthere" }, cfg)).toMatchObject({ subject: "", text: "Hi\nthere", html: "<p>Hi<br>there</p>" });
    expect(buildMail({ channel: "email", to: "a@b.com", body: "<p>Hi</p><p>there</p>" }, cfg)).toMatchObject({ text: "Hi\n\nthere", html: "<p>Hi</p><p>there</p>" });
  });

  it("adds Reply-To when set", () => {
    expect(buildMail({ channel: "email", to: "a@b.com", body: "x" }, { ...cfg, replyTo: "help@acme.test" }).replyTo).toBe("help@acme.test");
  });
});

describe("smtp provider", () => {
  function fakeTransport(sendMail = vi.fn().mockResolvedValue({ messageId: "<id@acme>", accepted: ["a@b.com"], rejected: [] })) {
    const close = vi.fn();
    const make = vi.fn(() => ({ sendMail, close }));
    return { make, sendMail, close, provider: createSmtpProvider(make as never) };
  }

  it("is email only and reports missing settings", () => {
    const { provider } = fakeTransport();
    expect(provider.name).toBe("smtp");
    expect(provider.channels).toEqual(["email"]);
    expect(provider.configError?.()).toBeNull();
    configure({ SMTP_HOST: "" });
    expect(provider.configError?.()).toBe("set SMTP_HOST");
  });

  it("sends through a pooled transport with the login and returns the message id", async () => {
    configure({ SMTP_USER: "me", SMTP_PASS: "secret" });
    const { provider, make, sendMail } = fakeTransport();
    const res = await provider.send({ channel: "email", to: "a@b.com", subject: "Hi", body: "Hi", html: "<p>Hi</p>" });
    expect(res).toEqual({ ok: true, providerMessageId: "<id@acme>" });
    expect(make).toHaveBeenCalledWith({ host: "smtp.example.com", port: 587, secure: false, auth: { user: "me", pass: "secret" }, pool: true, maxConnections: 3 });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: "Acme <news@acme.test>", to: "a@b.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" }));
  });

  it("reuses the transport and rebuilds it when the settings change", async () => {
    const { provider, make, close } = fakeTransport();
    const msg = { channel: "email" as const, to: "a@b.com", body: "x" };
    await provider.send(msg);
    await provider.send(msg);
    expect(make).toHaveBeenCalledTimes(1);
    configure({ SMTP_HOST: "smtp2.example.com" });
    await provider.send(msg);
    expect(make).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("reports errors and rejected recipients as failures", async () => {
    const { provider, sendMail } = fakeTransport(vi.fn().mockRejectedValue(new Error("Invalid login")));
    expect(await provider.send({ channel: "email", to: "a@b.com", body: "x" })).toEqual({ ok: false, error: "Invalid login" });
    sendMail.mockResolvedValue({ messageId: "x", accepted: [], rejected: ["a@b.com"], response: "550 no such user" });
    expect(await provider.send({ channel: "email", to: "a@b.com", body: "x" })).toEqual({ ok: false, error: "Rejected by the mail server: 550 no such user" });
  });

  it("fails without sending when not configured or asked for another channel", async () => {
    const { provider, sendMail } = fakeTransport();
    expect(await provider.send({ channel: "sms", to: "+1", body: "x" })).toEqual({ ok: false, error: "SMTP can't send sms" });
    configure({ SMTP_FROM: "" });
    expect(await provider.send({ channel: "email", to: "a@b.com", body: "x" })).toEqual({ ok: false, error: "SMTP is not configured: set SMTP_FROM" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
