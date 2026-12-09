import { describe, expect, it } from "vitest";
import { cycleIndex } from "@/lib/menu";

describe("cycleIndex", () => {
  it("moves down and up, wrapping at both ends", () => {
    expect(cycleIndex(0, 1, 3)).toBe(1);
    expect(cycleIndex(2, 1, 3)).toBe(0);
    expect(cycleIndex(0, -1, 3)).toBe(2);
  });

  it("starts at the first item going down and the last going up", () => {
    expect(cycleIndex(-1, 1, 3)).toBe(0);
    expect(cycleIndex(-1, -1, 3)).toBe(2);
  });

  it("is -1 for an empty menu", () => {
    expect(cycleIndex(0, 1, 0)).toBe(-1);
  });
});
