import { afterEach, describe, expect, it, vi } from "vitest";
import { getProvider, providerNameFor, providerStatus } from "@/lib/actions/registry";
import { mockProvider } from "@/lib/actions/providers/mock";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("provider registry", () => {
  it("defaults every channel to the mock provider", () => {
    vi.stubEnv("EMAIL_PROVIDER", "");
    expect(providerNameFor("email")).toBe("mock");
    expect(getProvider("sms")).toBe(mockProvider);
  });

  it("reports an unregistered provider as not ready", () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "does-not-exist");
    expect(() => getProvider("whatsapp")).toThrow(/not a registered provider/);
    expect(providerStatus().whatsapp).toMatchObject({ provider: "does-not-exist", ready: false });
  });
});

describe("mock provider", () => {
  it("reports success with a message id and sends nothing", async () => {
    vi.stubEnv("MOCK_PROVIDER_LOG", "off");
    const r = await mockProvider.send({ channel: "sms", to: "+84901234567", body: "hi" });
    expect(r.ok).toBe(true);
    expect(r.ok && r.providerMessageId).toMatch(/^mock_/);
  });
});
