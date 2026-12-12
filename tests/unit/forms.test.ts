import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { buildFormLink, checkFormUrl, detectProvider, formLinkValues, formPlaceholders, formsForRun, parseGooglePrefill } from "@/lib/forms";

const GOOGLE = "https://docs.google.com/forms/d/e/1FAIpQLSf_abc/viewform";

describe("checkFormUrl", () => {
  it("accepts each provider's own hosts over https", () => {
    for (const [p, url] of [
      ["google", GOOGLE],
      ["google", "https://forms.gle/AbC123"],
      ["microsoft", "https://forms.office.com/r/XyZ"],
      ["microsoft", "https://forms.microsoft.com/Pages/ResponsePage.aspx?id=1"],
      ["other", "https://tally.so/r/abc"],
    ] as const) {
      expect(checkFormUrl(p, url), url).toMatchObject({ ok: true });
    }
  });

  it("rejects other hosts, http, credentials and script URLs", () => {
    expect(checkFormUrl("google", "https://evil.example/forms/x")).toMatchObject({ ok: false });
    expect(checkFormUrl("google", "https://docs.google.com/document/d/1")).toMatchObject({ ok: false });
    expect(checkFormUrl("microsoft", GOOGLE)).toMatchObject({ ok: false });
    expect(checkFormUrl("other", "http://tally.so/r/abc")).toMatchObject({ ok: false, error: expect.stringMatching(/https/) });
    expect(checkFormUrl("other", "https://user:pw@tally.so/r")).toMatchObject({ ok: false });
    expect(checkFormUrl("other", "javascript:alert(1)")).toMatchObject({ ok: false });
    expect(checkFormUrl("other", "data:text/html,hi")).toMatchObject({ ok: false });
    expect(checkFormUrl("other", "not a url")).toMatchObject({ ok: false });
  });
});

describe("detectProvider", () => {
  it("knows Google and Microsoft links", () => {
    expect(detectProvider("https://forms.gle/x")).toBe("google");
    expect(detectProvider(GOOGLE)).toBe("google");
    expect(detectProvider("https://forms.office.com/r/x")).toBe("microsoft");
    expect(detectProvider("https://tally.so/r/x")).toBe("other");
    expect(detectProvider("nonsense")).toBe("other");
  });
});

describe("parseGooglePrefill", () => {
  it("splits a pre-filled link into the form address and its entries", () => {
    const out = parseGooglePrefill(`${GOOGLE}?usp=pp_url&entry.111=Email&entry.2222=Full+name&other=1#x`);
    expect(out).toEqual({ formUrl: GOOGLE, entries: [{ entryId: "111", sample: "Email" }, { entryId: "2222", sample: "Full name" }] });
  });

  it("returns null without entries or for bad links", () => {
    expect(parseGooglePrefill(GOOGLE)).toBeNull();
    expect(parseGooglePrefill("x")).toBeNull();
  });
});

describe("buildFormLink", () => {
  const form = { provider: "google" as const, formUrl: GOOGLE, prefill: { "111": "email", "222": "full_name", "333": "missing" } };

  it("pre-fills Google Forms with each row's values, URL-encoded, skipping empty ones", () => {
    const link = buildFormLink(form, { email: "an+1@x.co", full_name: "Nguyễn & Co" });
    const u = new URL(link);
    expect(u.origin + u.pathname).toBe(GOOGLE);
    expect(u.searchParams.get("usp")).toBe("pp_url");
    expect(u.searchParams.get("entry.111")).toBe("an+1@x.co");
    expect(u.searchParams.get("entry.222")).toBe("Nguyễn & Co");
    expect(u.searchParams.has("entry.333")).toBe(false);
    expect(link).toContain("an%2B1%40x.co");
  });

  it("keeps Microsoft and other links as they are", () => {
    const ms = { provider: "microsoft" as const, formUrl: "https://forms.office.com/r/X?lang=vi", prefill: {} };
    expect(buildFormLink(ms, { email: "a@b.co" })).toBe(ms.formUrl);
    expect(buildFormLink({ ...form, prefill: {} }, { email: "a@b.co" })).toBe(GOOGLE);
  });
});

describe("form placeholders", () => {
  const forms = [
    { key: "survey", provider: "other" as const, formUrl: "https://a.test/1", prefill: {} },
    { key: "nps", provider: "other" as const, formUrl: "https://a.test/2", prefill: {} },
  ];

  it("offers {{form_link}} for the first form and {{form_link:key}} for each", () => {
    expect(formPlaceholders(forms)).toEqual(["form_link", "form_link:survey", "form_link:nps"]);
    expect(formPlaceholders([])).toEqual([]);
  });

  it("fills them per row", () => {
    expect(formLinkValues(forms, {})).toEqual({ form_link: "https://a.test/1", "form_link:survey": "https://a.test/1", "form_link:nps": "https://a.test/2" });
  });
});

describe("formsForRun", () => {
  const f = (n: number, key: string) => ({ id: tid(n), viewId: tid(1), name: key, key, provider: "other" as const, formUrl: `https://a.test/${key}`, identifierKey: "email", prefill: {}, createdAt: "" });

  it("puts the template's form first, so {{form_link}} opens it", () => {
    const forms = [f(1, "a"), f(2, "b")];
    expect(formsForRun(forms, tid(2)).map((x) => x.key)).toEqual(["b", "a"]);
    expect(formLinkValues(formsForRun(forms, tid(2)), {}).form_link).toBe("https://a.test/b");
  });

  it("keeps the view's order without a linked form or when it is gone, and keeps only what a run needs", () => {
    expect(formsForRun([f(1, "a"), f(2, "b")], null).map((x) => x.key)).toEqual(["a", "b"]);
    expect(formsForRun([f(1, "a")], tid(9)).map((x) => x.key)).toEqual(["a"]);
    expect(formsForRun([f(1, "a")], null)[0]).toEqual({ key: "a", provider: "other", formUrl: "https://a.test/a", prefill: {} });
  });
});
