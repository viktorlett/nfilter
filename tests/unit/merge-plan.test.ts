import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { matchColumn, missingOptions, planMerge, renameColumnRefs } from "@/lib/merge-plan";
import type { Column } from "@/lib/types";

const col = (key: string, name: string, type: Column["type"] = "text", options: string[] = []): Column =>
  ({ id: tid(1), key, name, type, options, required: false, position: 0, indexStatus: "none", indexError: null }) as Column;

describe("matchColumn", () => {
  const db = [col("full_name", "Full name"), col("stage_old", "Lead Stage")];
  it("matches by key first, then by name ignoring case, accents and separators", () => {
    expect(matchColumn({ key: "full_name", name: "Something else" }, db)?.key).toBe("full_name");
    expect(matchColumn({ key: "stage", name: "lead-stage" }, db)?.key).toBe("stage_old");
    expect(matchColumn({ key: "x", name: "Nothing" }, db)).toBeNull();
  });
});

describe("missingOptions", () => {
  it("lists the view's select options the database column lacks, ignoring case", () => {
    expect(missingOptions(col("s", "S", "select", ["New", "won"]), col("s", "S", "select", ["New", "Won", "Lost"]))).toEqual(["Lost"]);
    expect(missingOptions(col("s", "S", "text"), col("s", "S", "select", ["A"]))).toEqual([]);
  });
});

describe("planMerge", () => {
  it("counts filled, overwritten and unchanged rows, and writes in the database column's format", () => {
    const plan = planMerge(col("n", "N", "number"), [
      { recordId: tid(1), value: "5", current: null },
      { recordId: tid(2), value: 7, current: 3 },
      { recordId: tid(3), value: 4, current: 4 },
    ]);
    expect(plan).toMatchObject({ filled: 1, overwritten: 1, unchanged: 1, skipped: [] });
    expect(plan.writes).toEqual([
      { recordId: tid(1), value: 5 },
      { recordId: tid(2), value: 7 },
    ]);
  });

  it("skips values that don't fit the type, and never writes empty values", () => {
    const plan = planMerge(col("n", "N", "number"), [
      { recordId: tid(1), value: "abc", current: 1 },
      { recordId: tid(2), value: null, current: 9 },
      { recordId: tid(3), value: "", current: 9 },
    ]);
    expect(plan.writes).toEqual([]);
    expect(plan.skipped).toEqual([{ recordId: tid(1), value: "abc", error: expect.any(String) }]);
  });

  it("accepts select values once the options are there, and ignores the column's required flag", () => {
    const target = col("s", "S", "select", ["New"]);
    expect(planMerge({ ...target, required: true }, [{ recordId: tid(1), value: "Lost" }]).skipped).toHaveLength(1);
    expect(planMerge({ ...target, options: ["New", "Lost"] }, [{ recordId: tid(1), value: "Lost" }]).writes).toEqual([{ recordId: tid(1), value: "Lost" }]);
  });
});

describe("renameColumnRefs", () => {
  it("points conditions and sorts on one key at another, in nested groups too", () => {
    const out = renameColumnRefs(
      { type: "group", conjunction: "and", children: [{ type: "condition", columnKey: "a", operator: "equals", value: "x" }, { type: "group", conjunction: "or", children: [{ type: "condition", columnKey: "a", operator: "is_empty" }] }] },
      [{ columnKey: "a", direction: "asc" }, { columnKey: "b", direction: "desc" }],
      "a",
      "a_2",
    );
    expect(JSON.stringify(out)).not.toContain('"a"');
    expect(out.sorts[1].columnKey).toBe("b");
  });
});
