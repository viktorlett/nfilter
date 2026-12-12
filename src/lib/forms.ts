// Forms linked to a view: URL checks, Google Forms pre-fill and per-row links. Pure: runs in the browser too.
import type { FormProvider, RecordData, ViewForm } from "./types";
import { formatValue } from "./values";

/** Hosts each provider's forms live on. "other" allows any https host. */
const HOSTS: Record<Exclude<FormProvider, "other">, (u: URL) => boolean> = {
  google: (u) => (u.hostname === "docs.google.com" && u.pathname.startsWith("/forms/")) || u.hostname === "forms.gle",
  microsoft: (u) => ["forms.office.com", "forms.microsoft.com", "forms.cloud.microsoft"].includes(u.hostname),
};

export type FormUrlCheck = { ok: true; url: string } | { ok: false; error: string };

/** Accepts only https links without credentials, on the provider's own hosts. */
export function checkFormUrl(provider: FormProvider, raw: string): FormUrlCheck {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: "Enter the form's full link, starting with https://" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "The form link must start with https://" };
  if (u.username || u.password) return { ok: false, error: "The form link can't contain a user name or password" };
  if (provider !== "other" && !HOSTS[provider](u)) {
    return {
      ok: false,
      error: provider === "google" ? "A Google Forms link starts with https://docs.google.com/forms/ or https://forms.gle/" : "A Microsoft Forms link is on forms.office.com or forms.microsoft.com",
    };
  }
  return { ok: true, url: u.toString() };
}

/** Guesses the provider from a pasted link. */
export function detectProvider(raw: string): FormProvider {
  try {
    const u = new URL(raw.trim());
    if (HOSTS.google(u)) return "google";
    if (HOSTS.microsoft(u)) return "microsoft";
  } catch {}
  return "other";
}

/**
 * Reads a Google Forms "Get pre-filled link" URL: the form's address and each `entry.<id>=<sample>` field.
 * Returns null when the link has no entry fields.
 */
export function parseGooglePrefill(raw: string): { formUrl: string; entries: { entryId: string; sample: string }[] } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const entries = [...u.searchParams.entries()]
    .filter(([k]) => /^entry\.\d+$/.test(k))
    .map(([k, sample]) => ({ entryId: k.slice("entry.".length), sample }));
  if (!entries.length) return null;
  u.search = "";
  u.hash = "";
  return { formUrl: u.toString(), entries };
}

type FormLink = Pick<ViewForm, "provider" | "formUrl" | "prefill">;

/**
 * The form link for one row. Google Forms get the documented pre-fill parameters (usp=pp_url&entry.<id>=value)
 * for the mapped columns; Microsoft Forms has no per-field pre-fill, so its link is used as is.
 */
export function buildFormLink(form: FormLink, data: RecordData): string {
  const mapped = Object.entries(form.prefill ?? {});
  if (form.provider !== "google" || !mapped.length) return form.formUrl;
  const u = new URL(form.formUrl);
  u.searchParams.set("usp", "pp_url");
  for (const [entryId, key] of mapped) {
    const value = formatValue(data[key]);
    if (value !== "") u.searchParams.set(`entry.${entryId}`, value);
  }
  return u.toString();
}

/** Placeholders the view's forms add to messages: {{form_link}} (the first form) and {{form_link:<key>}}. */
export function formPlaceholders(forms: Pick<ViewForm, "key">[]): string[] {
  if (!forms.length) return [];
  return ["form_link", ...forms.map((f) => `form_link:${f.key}`)];
}

/** The values of those placeholders for one row. */
export function formLinkValues(forms: (FormLink & Pick<ViewForm, "key">)[], data: RecordData): Record<string, string> {
  const out: Record<string, string> = {};
  forms.forEach((f, i) => {
    const link = buildFormLink(f, data);
    if (i === 0) out.form_link = link;
    out[`form_link:${f.key}`] = link;
  });
  return out;
}

/** The forms a run keeps: the template's linked form first, so {{form_link}} points to it. */
export function formsForRun(forms: ViewForm[], formId: string | null): Pick<ViewForm, "key" | "provider" | "formUrl" | "prefill">[] {
  const ordered = formId ? [...forms.filter((f) => f.id === formId), ...forms.filter((f) => f.id !== formId)] : forms;
  return ordered.map(({ key, provider, formUrl, prefill }) => ({ key, provider, formUrl, prefill }));
}
