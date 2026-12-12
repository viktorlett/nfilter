import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { columnsForView, mergeViewData, stripColumnRefs } from "@/lib/view-columns";
import type { Column, FilterGroup } from "@/lib/types";

const col = (key: string, extra: Partial<Column> = {}): Column => ({
  id: tid(1),
  databaseId: tid(1),
  name: key,
  key,
  type: "text",
  required: false,
  options: [],
  position: 0,
  indexStatus: "none",
  indexError: null,
  ...extra,
});
const c = (columnKey: string) => ({ type: "condition" as const, columnKey, operator: "is_empty" as const });

describe("stripColumnRefs", () => {
  it("removes conditions and sorts on the given keys at every depth, keeping the rest", () => {
    const filter: FilterGroup = {
      type: "group",
      conjunction: "and",
      children: [c("stage"), c("plan"), { type: "group", conjunction: "or", children: [c("stage"), c("city")] }],
    };
    const out = stripColumnRefs(
      filter,
      [
        { columnKey: "stage", direction: "asc" },
        { columnKey: "plan", direction: "desc" },
      ],
      ["stage"],
    );
    expect(out.filter).toEqual({ type: "group", conjunction: "and", children: [c("plan"), { type: "group", conjunction: "or", children: [c("city")] }] });
    expect(out.sorts).toEqual([{ columnKey: "plan", direction: "desc" }]);
  });

  it("returns the same content and leaves the input alone when no key matches", () => {
    const filter: FilterGroup = { type: "group", conjunction: "and", children: [c("plan")] };
    const copy = structuredClone(filter);
    expect(stripColumnRefs(filter, [], []).filter).toEqual(copy);
    stripColumnRefs(filter, [], ["plan"]);
    expect(filter).toEqual(copy);
  });
});

describe("columnsForView", () => {
  it("puts the view's own columns after the database's, and none without a view", () => {
    const base = [col("name"), col("plan")];
    expect(columnsForView(base, null)).toBe(base);
    expect(columnsForView(base, { columns: [col("stage", { viewId: tid(3) })] }).map((x) => x.key)).toEqual(["name", "plan", "stage"]);
  });
});

describe("mergeViewData", () => {
  it("folds view values into data and drops viewData", () => {
    const merged = mergeViewData({ id: tid(1), createdAt: "", data: { name: "An" }, viewData: { stage: "Won" } });
    expect(merged).toEqual({ id: tid(1), createdAt: "", data: { name: "An", stage: "Won" } });
  });

  it("returns a record without view values unchanged", () => {
    const r = { id: tid(1), createdAt: "", data: { name: "An" } };
    expect(mergeViewData(r)).toBe(r);
  });
});
