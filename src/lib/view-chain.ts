// Views built as steps from another view: "All rows > Leads > Replied > Booked". Pure; runs anywhere.
//
// A step view stores the filter it inherited (a snapshot of its parent's filter when it was made) and its own
// filter as one AND of both: { and: [inherited, step] }. Queries just use that combined filter. The inherited
// part is locked: edits change only the step, so a step always narrows its parent's audience.
import type { FilterGroup, FilterNode } from "./types";

/** JSON with object keys sorted: MySQL stores JSON with its own key order, so plain JSON.stringify can differ. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
    return `{${entries
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const andGroup = (children: FilterNode[]): FilterGroup => ({ type: "group", conjunction: "and", children });

/** The filter a step view stores: its inherited filter AND this step's own conditions. */
export function combineFilters(inherited: FilterGroup, step: FilterGroup): FilterGroup {
  return andGroup([inherited, step]);
}

/**
 * Splits a step view's filter into its locked inherited part and its own step. A view that isn't a step (or a
 * filter that no longer starts with the inherited part) is all step.
 */
export function splitFilter(filter: FilterGroup, inherited: FilterGroup | null | undefined): { inherited: FilterGroup | null; step: FilterGroup } {
  const [first, second, ...rest] = filter.children;
  if (inherited && filter.conjunction === "and" && rest.length === 0 && second?.type === "group" && same(first, inherited)) {
    return { inherited, step: second };
  }
  return { inherited: null, step: filter };
}

/**
 * The conditions to add on top of `saved` to get what the editor shows, for a new step made from an edited
 * view: the conditions that were added (when both are AND), else the whole edited filter. Either way
 * `saved AND result` never matches more rows than `saved`, so the new view narrows the one it came from.
 */
export function stepDelta(edited: FilterGroup, saved: FilterGroup): FilterGroup {
  if (edited.conjunction !== "and" || saved.conjunction !== "and") return same(edited, saved) ? andGroup([]) : edited;
  return andGroup(edited.children.filter((c) => !saved.children.some((s) => same(s, c))));
}

export interface ChainView {
  id: number;
  name: string;
  parentViewId: number | null;
}

/** The views from the first step down to `viewId`, at most `max` (the nearest ones). Safe against loops. */
export function viewChain(views: ChainView[], viewId: number, max = 10): { chain: ChainView[]; more: boolean } {
  const byId = new Map(views.map((v) => [v.id, v]));
  const chain: ChainView[] = [];
  const seen = new Set<number>();
  let cur = byId.get(viewId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentViewId == null ? undefined : byId.get(cur.parentViewId);
  }
  return chain.length > max ? { chain: chain.slice(-max), more: true } : { chain, more: false };
}
