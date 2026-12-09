import { describe, expect, it } from "vitest";
import { limitedTotal, parseRowLimit, scopeForStep } from "@/lib/row-scope";
import { MAX_ROW_LIMIT, type FilterGroup } from "@/lib/types";

const f: FilterGroup = { type: "group", conjunction: "and", children: [] };

describe("scopeForStep", () => {
  it("is null when nothing up the chain has a limit", () => {
    expect(scopeForStep({ filter: f, sorts: [], rowLimit: null, parentScope: null })).toBeNull();
  });

  it("is the parent's rows when it has a limit, carrying the parent's own scope", () => {
    const outer = { filter: f, sorts: [], limit: 10 };
    expect(scopeForStep({ filter: f, sorts: [{ columnKey: "x", direction: "desc" }], rowLimit: 5, parentScope: null })).toEqual({
      filter: f,
      sorts: [{ columnKey: "x", direction: "desc" }],
      limit: 5,
      scope: null,
    });
    expect(scopeForStep({ filter: f, sorts: [], rowLimit: null, parentScope: outer })).toEqual({ filter: f, sorts: [], limit: null, scope: outer });
  });
});

describe("parseRowLimit", () => {
  it("accepts whole numbers in range (with thousands separators) and empty for no limit", () => {
    expect(parseRowLimit("500")).toEqual({ ok: true, value: 500 });
    expect(parseRowLimit(" 1,000 ")).toEqual({ ok: true, value: 1000 });
    expect(parseRowLimit("")).toEqual({ ok: true, value: null });
    expect(parseRowLimit(String(MAX_ROW_LIMIT))).toEqual({ ok: true, value: MAX_ROW_LIMIT });
  });

  it("refuses zero, negatives, text and too large", () => {
    for (const s of ["0", "-5", "abc", "1e3", String(MAX_ROW_LIMIT + 1)]) expect(parseRowLimit(s).ok).toBe(false);
  });
});

describe("limitedTotal", () => {
  it("caps the matches at the limit", () => {
    expect(limitedTotal(120, 50)).toBe(50);
    expect(limitedTotal(20, 50)).toBe(20);
    expect(limitedTotal(20, null)).toBe(20);
  });
});
