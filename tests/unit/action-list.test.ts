import { describe, expect, it } from "vitest";
import { filterActions, mergeActions, stepIndex } from "@/lib/action-list";
import type { ActionRun } from "@/lib/types";
import { tid } from "../helpers/ids";

const r = (n: number, status: ActionRun["status"], createdAt: string, name = `Run ${n}`, templateName: string | null = null) =>
  ({ id: tid(n), status, createdAt, name, templateName }) as ActionRun;

describe("mergeActions", () => {
  it("puts saved and sent actions together, newest first, ties by id", () => {
    const list = mergeActions([r(5, "draft", "2026-12-09 10:00:00")], [r(3, "completed", "2026-12-09 11:00:00"), r(4, "failed", "2026-12-09 10:00:00")]);
    expect(list.map((x) => x.id)).toEqual([tid(3), tid(5), tid(4)]);
  });

  it("lists a run once even if it shows up in both lists", () => {
    expect(mergeActions([r(1, "draft", "2026-12-09 10:00:00")], [r(1, "queued", "2026-12-09 10:05:00")]).map((x) => [x.id, x.status])).toEqual([[tid(1), "queued"]]);
  });
});

describe("filterActions", () => {
  const list = [r(1, "draft", "x", "January check-in"), r(2, "completed", "x", "Renewal", "Check-in template"), r(3, "running", "x", "Promo")];

  it("keeps saved or sent ones", () => {
    expect(filterActions(list, "all", "").map((x) => x.id)).toEqual([tid(1), tid(2), tid(3)]);
    expect(filterActions(list, "saved", "").map((x) => x.id)).toEqual([tid(1)]);
    expect(filterActions(list, "sent", "").map((x) => x.id)).toEqual([tid(2), tid(3)]);
  });

  it("searches names and template names, ignoring case and spaces", () => {
    expect(filterActions(list, "all", "  CHECK-IN ").map((x) => x.id)).toEqual([tid(1), tid(2)]);
    expect(filterActions(list, "sent", "check").map((x) => x.id)).toEqual([tid(2)]);
    expect(filterActions(list, "all", "nothing")).toEqual([]);
  });
});

describe("stepIndex", () => {
  it("moves within the list and stops at its ends", () => {
    expect(stepIndex(0, 1, 3)).toBe(1);
    expect(stepIndex(2, 1, 3)).toBe(2);
    expect(stepIndex(0, -1, 3)).toBe(0);
    expect(stepIndex(5, -1, 3)).toBe(2);
    expect(stepIndex(0, 1, 0)).toBe(-1);
  });
});
