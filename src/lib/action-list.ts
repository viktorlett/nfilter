// The view's actions as one list for the Action list popup: saved and sent together, newest first. Pure.
import type { ActionRun } from "./types";

export type ActionListFilter = "all" | "saved" | "sent";

/** Saved (draft) and sent runs in one list, newest first; a run listed twice appears once. */
export function mergeActions(drafts: ActionRun[], sent: ActionRun[]): ActionRun[] {
  const byId = new Map<string, ActionRun>();
  for (const r of [...drafts, ...sent]) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.createdAt < b.createdAt ? 1 : -1));
}

/** Keeps the saved or sent ones, and those whose name or template contains the search text (any case). */
export function filterActions(list: ActionRun[], filter: ActionListFilter, query: string): ActionRun[] {
  const q = query.trim().toLowerCase();
  return list.filter(
    (r) =>
      (filter === "all" || (filter === "saved") === (r.status === "draft")) &&
      (!q || `${r.name} ${r.templateName ?? ""}`.toLowerCase().includes(q)),
  );
}

/** The index after stepping by `delta`, kept inside the list; -1 for an empty list. */
export function stepIndex(index: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  return Math.min(length - 1, Math.max(0, index + delta));
}
