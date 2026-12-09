// Message templates: "Hi {{first_name}}" is filled from the row's values by column key.
// {{form_link}} and {{form_link:<form key>}} are filled with the view's form links (src/lib/forms.ts).
import type { RecordData } from "./types";
import { formatValue } from "./values";

export const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+(?::[a-z0-9_]+)?)\s*\}\}/g;

export function renderTemplate(template: string, data: Record<string, RecordData[string] | string>): string {
  return template.replace(PLACEHOLDER_RE, (_, key: string) => formatValue(data[key]));
}

export function templateKeys(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1]);
}

/** Placeholders in a subject and body that are not among the known keys, without repeats. */
export function unknownPlaceholders(known: Iterable<string>, ...texts: (string | null | undefined)[]): string[] {
  const keys = new Set(known);
  return [...new Set(texts.flatMap((t) => templateKeys(t ?? "")).filter((k) => !keys.has(k)))];
}
