// Message templates: "Hi {{first_name}}" is filled from the row's values by column key.
import type { RecordData } from "./types";
import { formatValue } from "./values";

export const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function renderTemplate(template: string, data: RecordData): string {
  return template.replace(PLACEHOLDER_RE, (_, key: string) => formatValue(data[key]));
}

export function templateKeys(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1]);
}
