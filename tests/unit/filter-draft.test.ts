import { describe, expect, it } from "vitest";
import { draftChanged } from "@/lib/filter-draft";
import { emptyFilter, type FilterGroup } from "@/lib/types";

const withCond = (value: string): FilterGroup => ({ type: "group", conjunction: "and", children: [{ type: "condition", columnKey: "plan", operator: "equals", value }] });

describe("draftChanged", () => {
  it("is false when the draft is what the grid shows", () => {
    expect(draftChanged({ filter: withCond("Pro"), limit: 10 }, { filter: withCond("Pro"), limit: 10 })).toBe(false);
    expect(draftChanged({ filter: emptyFilter(), limit: null }, { filter: emptyFilter(), limit: null })).toBe(false);
  });

  it.each([
    ["a condition value", { filter: withCond("Free"), limit: 10 }],
    ["a removed condition", { filter: emptyFilter(), limit: 10 }],
    ["the row limit", { filter: withCond("Pro"), limit: 20 }],
    ["clearing the row limit", { filter: withCond("Pro"), limit: null }],
  ])("is true after changing %s", (_label, draft) => {
    expect(draftChanged({ filter: withCond("Pro"), limit: 10 }, draft)).toBe(true);
  });
});
