import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import {
  columnNamesFromHeader,
  conditionFits,
  convertCell,
  dropUnfitConditions,
  planRetype,
  retypeViewFilters,
  suggestSelectOptions,
  type RetypeColumn,
} from "@/lib/column-type";
import type { CellValue, ColumnType, FilterCondition, FilterGroup } from "@/lib/types";

const col = (type: ColumnType, extra: Partial<RetypeColumn> = {}): RetypeColumn => ({ type, required: false, options: [], ...extra });
const cond = (columnKey: string, operator: FilterCondition["operator"], value?: string | string[]): FilterCondition => ({ type: "condition", columnKey, operator, value });
const group = (...children: FilterGroup["children"]): FilterGroup => ({ type: "group", conjunction: "and", children });

describe("convertCell", () => {
  it.each<[ColumnType, CellValue | undefined, CellValue]>([
    ["number", "42", 42],
    ["number", " -3.5 ", -3.5],
    ["number", 7, 7],
    ["text", 42, "42"],
    ["text", true, "true"],
    ["text", null, null],
    ["text", undefined, null],
    ["email", "Jane@Example.com", "jane@example.com"],
    ["phone", "+84 912-345 678", "+84912345678"],
    ["phone", "+84912345678", "+84912345678"],
    ["date", "2026-01-31", "2026-01-31"],
    ["boolean", "yes", true],
    ["boolean", "0", false],
    ["boolean", null, false],
    ["boolean", true, true],
    ["select", "pro", "Pro"],
  ])("reads %s from %j as %j", (type, stored, expected) => {
    expect(convertCell(col(type, { options: ["Free", "Pro"] }), stored)).toEqual({ ok: true, value: expected });
  });

  it.each<[ColumnType, CellValue]>([
    ["number", "1,200"],
    ["email", "not an email"],
    ["phone", "call me"],
    ["date", "31/01/2026"],
    ["boolean", "maybe"],
    ["select", "Gold"],
  ])("refuses %s from %j", (type, stored) => {
    const r = convertCell(col(type, { options: ["Free", "Pro"] }), stored);
    expect(r.ok).toBe(false);
  });

  it("refuses an empty value in a required column", () => {
    expect(convertCell(col("number", { required: true }), null)).toEqual({ ok: false, error: "is required" });
  });
});

describe("planRetype", () => {
  it("lists only the values that change, and those that don't fit", () => {
    const plan = planRetype(col("number"), [
      { recordId: tid(1), value: "42" },
      { recordId: tid(2), value: 7 },
      { recordId: tid(3), value: null },
      { recordId: tid(4), value: "abc" },
      { recordId: tid(5), value: undefined },
    ]);
    expect(plan.changes).toEqual([{ recordId: tid(1), value: 42 }]);
    expect(plan.problems).toEqual([{ recordId: tid(4), value: "abc", error: '"abc" is not a number' }]);
  });

  it("writes a missing value as null only when it changes", () => {
    expect(planRetype(col("boolean"), [{ recordId: tid(1), value: undefined }]).changes).toEqual([{ recordId: tid(1), value: false }]);
    expect(planRetype(col("text"), [{ recordId: tid(1), value: undefined }]).changes).toEqual([]);
  });
});

describe("suggestSelectOptions", () => {
  it("keeps distinct non-empty values in first-seen order, ignoring case", () => {
    expect(suggestSelectOptions(["Pro", "free", null, "", " PRO ", "Free", undefined, 3])).toEqual(["Pro", "free", "3"]);
  });

  it("gives up past the limit", () => {
    expect(suggestSelectOptions(["a", "b", "c"], 2)).toBeNull();
    expect(suggestSelectOptions(["a", "b"], 2)).toEqual(["a", "b"]);
  });
});

describe("conditionFits", () => {
  it.each<[ColumnType, FilterCondition, boolean]>([
    ["number", cond("x", "contains", "1"), false],
    ["number", cond("x", "equals", "12"), true],
    ["number", cond("x", "equals", "abc"), false],
    ["number", cond("x", "equals", ""), true],
    ["number", cond("x", "is_empty"), true],
    ["date", cond("x", "equals", "2026-01-31"), true],
    ["date", cond("x", "equals", "Jan 31"), false],
    ["text", cond("x", "gt", "3"), false],
    ["email", cond("x", "contains", "@"), true],
    ["boolean", cond("x", "is_empty"), false],
    ["select", cond("x", "is_any_of", ["a", "b"]), true],
  ])("for %s: %j fits = %s", (type, node, fits) => {
    expect(conditionFits(type, node)).toBe(fits);
  });
});

describe("dropUnfitConditions", () => {
  it("removes unfit conditions on the column, in nested groups too, and counts them", () => {
    const filter = group(cond("age", "contains", "3"), cond("name", "contains", "a"), { type: "group", conjunction: "or", children: [cond("age", "equals", "x"), cond("age", "gt", "18")] });
    const out = dropUnfitConditions(filter, "age", "number");
    expect(out.removed).toBe(2);
    expect(out.filter).toEqual(group(cond("name", "contains", "a"), { type: "group", conjunction: "or", children: [cond("age", "gt", "18")] }));
  });

  it("leaves other columns' conditions alone", () => {
    const filter = group(cond("name", "contains", "a"));
    expect(dropUnfitConditions(filter, "age", "boolean")).toEqual({ filter, removed: 0 });
  });
});

describe("retypeViewFilters", () => {
  it("cleans the filter, the locked parent filter and the parent scope, counting the filter only", () => {
    const parentFilter = group(cond("age", "contains", "3"));
    const out = retypeViewFilters(
      {
        filter: group(parentFilter, cond("age", "starts_with", "1")),
        parentFilter,
        parentScope: { filter: parentFilter, sorts: [], limit: 10, scope: { filter: parentFilter, sorts: [], limit: 5 } },
      },
      "age",
      "number",
    );
    expect(out.removed).toBe(2);
    expect(out.filter).toEqual(group(group()));
    expect(out.parentFilter).toEqual(group());
    expect(out.parentScope).toEqual({ filter: group(), sorts: [], limit: 10, scope: { filter: group(), sorts: [], limit: 5, scope: null } });
  });

  it("keeps empty parents empty", () => {
    expect(retypeViewFilters({ filter: group(), parentFilter: null, parentScope: null }, "a", "text")).toEqual({ filter: group(), parentFilter: null, parentScope: null, removed: 0 });
  });
});

describe("columnNamesFromHeader", () => {
  it("trims, names blank headers and makes names unique ignoring case", () => {
    expect(columnNamesFromHeader([" Name ", "", "email", "Email", "EMAIL", "﻿City"])).toEqual(["Name", "Column 2", "email", "Email 2", "EMAIL 3", "City"]);
  });

  it("avoids names already taken", () => {
    expect(columnNamesFromHeader(["Stage", "Notes"], ["stage"])).toEqual(["Stage 2", "Notes"]);
  });

  it("cuts very long names", () => {
    expect(columnNamesFromHeader(["x".repeat(300)])[0].length).toBeLessThanOrEqual(191);
  });
});
