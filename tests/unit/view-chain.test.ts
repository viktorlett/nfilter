import { describe, expect, it } from "vitest";
import { combineFilters, splitFilter, stepDelta, viewChain } from "@/lib/view-chain";
import type { FilterGroup } from "@/lib/types";

const cond = (columnKey: string, value: string) => ({ type: "condition" as const, columnKey, operator: "equals" as const, value });
const and = (...children: FilterGroup["children"]): FilterGroup => ({ type: "group", conjunction: "and", children });
const or = (...children: FilterGroup["children"]): FilterGroup => ({ type: "group", conjunction: "or", children });

describe("combineFilters / splitFilter", () => {
  const inherited = and(cond("plan", "Pro"));
  const step = and(cond("replied", "Yes"));

  it("stores the inherited filter AND the step, and splits it back", () => {
    const f = combineFilters(inherited, step);
    expect(f).toEqual(and(inherited, step));
    expect(splitFilter(f, inherited)).toEqual({ inherited, step });
  });

  it("ignores key order (MySQL reorders the keys of stored JSON)", () => {
    const stored = JSON.parse('{"children":[{"value":"Pro","operator":"equals","columnKey":"plan","type":"condition"}],"conjunction":"and","type":"group"}');
    expect(splitFilter(combineFilters(inherited, step), stored).step).toEqual(step);
  });

  it("works when the inherited filter is empty (a step from an unfiltered view)", () => {
    const f = combineFilters(and(), step);
    expect(splitFilter(f, and())).toEqual({ inherited: and(), step });
  });

  it("treats a view without an inherited part, or a filter that no longer starts with it, as all step", () => {
    const plain = and(cond("plan", "Pro"));
    expect(splitFilter(plain, null)).toEqual({ inherited: null, step: plain });
    expect(splitFilter(and(and(cond("plan", "Free")), step), inherited)).toEqual({ inherited: null, step: and(and(cond("plan", "Free")), step) });
    expect(splitFilter(or(inherited, step), inherited).inherited).toBeNull();
  });
});

describe("stepDelta", () => {
  const saved = and(cond("plan", "Pro"), cond("city", "Hanoi"));

  it("is the added conditions when both are AND", () => {
    expect(stepDelta(and(cond("plan", "Pro"), cond("city", "Hanoi"), cond("replied", "Yes")), saved)).toEqual(and(cond("replied", "Yes")));
  });

  it("keeps a changed condition (the saved one still applies, so it only narrows)", () => {
    expect(stepDelta(and(cond("plan", "Pro"), cond("city", "Da Nang")), saved)).toEqual(and(cond("city", "Da Nang")));
  });

  it("is empty when nothing changed, and the whole edited filter for OR filters", () => {
    expect(stepDelta(saved, saved)).toEqual(and());
    const edited = or(cond("plan", "Pro"), cond("plan", "Free"));
    expect(stepDelta(edited, saved)).toEqual(edited);
    expect(stepDelta(or(cond("plan", "Pro")), or(cond("plan", "Pro")))).toEqual(and());
  });
});

describe("viewChain", () => {
  const views = [
    { id: 1, name: "Leads", parentViewId: null },
    { id: 2, name: "Replied", parentViewId: 1 },
    { id: 3, name: "Booked", parentViewId: 2 },
    { id: 4, name: "Orphan", parentViewId: 99 },
  ];

  it("lists the steps from the first one down to the view", () => {
    expect(viewChain(views, 3).chain.map((v) => v.name)).toEqual(["Leads", "Replied", "Booked"]);
    expect(viewChain(views, 1)).toEqual({ chain: [views[0]], more: false });
  });

  it("stops at a missing parent, keeps the nearest steps past the limit, and survives a loop", () => {
    expect(viewChain(views, 4).chain.map((v) => v.name)).toEqual(["Orphan"]);
    expect(viewChain(views, 3, 2)).toEqual({ chain: [views[1], views[2]], more: true });
    const loop = [
      { id: 1, name: "A", parentViewId: 2 },
      { id: 2, name: "B", parentViewId: 1 },
    ];
    expect(viewChain(loop, 1).chain.map((v) => v.name)).toEqual(["B", "A"]);
    expect(viewChain(views, 42).chain).toEqual([]);
  });
});
