import { describe, expect, it } from "vitest";
import { COLUMN_TYPE_TONE, initials, percent, TONES, toneFor } from "@/lib/appearance";
import { COLUMN_TYPES } from "@/lib/types";

describe("initials", () => {
  it.each([
    ["Lan Pham", "LP"],
    ["lan", "L"],
    ["Nguyễn Văn An", "NV"],
    ["đức anh", "ĐA"],
    ["an.nguyen@example.com", "AN"],
    ["  mary-jane  watson ", "MJ"],
    ["", "?"],
    ["   ", "?"],
  ])("%j -> %j", (input, expected) => {
    expect(initials(input)).toBe(expected);
  });
});

describe("toneFor", () => {
  it("always gives the same text the same tone, never gray by default", () => {
    for (const seed of ["lan@example.com", "Pro", "Hanoi", "", "Ⅻ"]) {
      expect(toneFor(seed)).toBe(toneFor(seed));
      expect(toneFor(seed)).not.toBe("gray");
      expect(TONES).toContain(toneFor(seed));
    }
  });

  it("spreads different texts over several tones", () => {
    const seen = new Set(["Free", "Pro", "Enterprise", "Hanoi", "Da Nang", "Singapore", "a", "b", "c", "d"].map((s) => toneFor(s)));
    expect(seen.size).toBeGreaterThan(3);
  });

  it("picks only from the tones given", () => {
    expect(["blue", "green"]).toContain(toneFor("anything", ["blue", "green"]));
  });
});

describe("percent", () => {
  it.each([
    [0, 10, 0],
    [1, 3, 33],
    [2, 3, 67],
    [10, 10, 100],
    [12, 10, 100],
    [5, 0, 0],
    [-1, 10, 0],
    [Number.NaN, 10, 0],
  ])("percent(%s, %s) = %s", (part, total, expected) => {
    expect(percent(part, total)).toBe(expected);
  });
});

describe("COLUMN_TYPE_TONE", () => {
  it("has a tone for every column type", () => {
    for (const type of COLUMN_TYPES) expect(TONES).toContain(COLUMN_TYPE_TONE[type]);
  });
});
