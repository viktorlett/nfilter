// The filter panel edits a draft; the grid only queries when the user presses Search. Pure; runs in the browser.
import type { FilterGroup } from "./types";

export interface FilterQuery {
  filter: FilterGroup;
  /** The row limit (null: every row). */
  limit: number | null;
}

/** True when the draft differs from what the grid is showing, so Search has something to apply. */
export function draftChanged(applied: FilterQuery, draft: FilterQuery): boolean {
  return JSON.stringify(applied.filter) !== JSON.stringify(draft.filter) || applied.limit !== draft.limit;
}
