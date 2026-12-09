// Row limits and the scopes they create for step views. Pure; runs anywhere.
import { MAX_ROW_LIMIT, type RowScope, type SortRule, type FilterGroup } from "./types";

/**
 * The rows a step made from `parent` stays inside: the parent's own rows (filter, sort, limit, and its own
 * scope) when there is a limit anywhere up the chain, else null (the inherited filter is then enough).
 */
export function scopeForStep(parent: { filter: FilterGroup; sorts: SortRule[]; rowLimit: number | null; parentScope: RowScope | null }): RowScope | null {
  if (parent.rowLimit == null && !parent.parentScope) return null;
  return { filter: parent.filter, sorts: parent.sorts, limit: parent.rowLimit, scope: parent.parentScope };
}

/** The limit typed in the filter panel: a whole number from 1 to MAX_ROW_LIMIT, or null for none. */
export function parseRowLimit(input: string): { ok: true; value: number | null } | { ok: false } {
  const s = input.trim().replace(/[\s,.]/g, "");
  if (s === "") return { ok: true, value: null };
  if (!/^\d+$/.test(s)) return { ok: false };
  const n = Number(s);
  return n >= 1 && n <= MAX_ROW_LIMIT ? { ok: true, value: n } : { ok: false };
}

/** The number of rows a view shows: the matches, at most the limit. */
export const limitedTotal = (matches: number, limit: number | null | undefined) => (limit == null ? matches : Math.min(matches, limit));
