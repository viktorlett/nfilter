import { describe, expect, it } from "vitest";
import { formatValue, isEmptyInput, parseValue, slugifyKey } from "@/lib/values";
import type { ColumnType } from "@/lib/types";

const col = (type: ColumnType, extra: { required?: boolean; options?: string[] } = {}) => ({
  type,
  required: extra.required ?? false,
  options: extra.options ?? [],
});

describe("parseValue", () => {
  it("returns null for empty optional values and an error for empty required ones", () => {
    expect(parseValue(col("text"), "  ")).toEqual({ ok: true, value: null });
    expect(parseValue(col("text"), undefined)).toEqual({ ok: true, value: null });
    expect(parseValue(col("text", { required: true }), "")).toEqual({ ok: false, error: "is required" });
  });

  it("trims text", () => {
    expect(parseValue(col("text"), "  hi  ")).toEqual({ ok: true, value: "hi" });
  });

  it.each([
    ["42", 42],
    ["-3.5", -3.5],
    [".5", 0.5],
    ["1e3", 1000],
    [7, 7],
  ])("parses number %s", (input, expected) => {
    expect(parseValue(col("number"), input)).toEqual({ ok: true, value: expected });
  });

  it.each(["1,234", "abc", "1.2.3", "12px"])("rejects number %s", (input) => {
    expect(parseValue(col("number"), input).ok).toBe(false);
  });

  it("lowercases valid emails and rejects invalid ones", () => {
    expect(parseValue(col("email"), "Jane@Example.COM")).toEqual({ ok: true, value: "jane@example.com" });
    expect(parseValue(col("email"), "jane@").ok).toBe(false);
    expect(parseValue(col("email"), "a b@c.d").ok).toBe(false);
  });

  it("normalizes phones and rejects invalid ones", () => {
    expect(parseValue(col("phone"), "+1 (415) 555-0123")).toEqual({ ok: true, value: "+14155550123" });
    expect(parseValue(col("phone"), "090.123.4567")).toEqual({ ok: true, value: "0901234567" });
    expect(parseValue(col("phone"), "12").ok).toBe(false);
    expect(parseValue(col("phone"), "call me").ok).toBe(false);
  });

  it("accepts real YYYY-MM-DD dates only", () => {
    expect(parseValue(col("date"), "2024-02-29")).toEqual({ ok: true, value: "2024-02-29" });
    expect(parseValue(col("date"), "2025-02-29").ok).toBe(false);
    expect(parseValue(col("date"), "2025-13-01").ok).toBe(false);
    expect(parseValue(col("date"), "31/01/2025").ok).toBe(false);
  });

  it.each([
    ["yes", true],
    ["TRUE", true],
    ["1", true],
    ["x", true],
    ["no", false],
    ["0", false],
    ["", false],
    [true, true],
    [false, false],
  ])("parses boolean %s", (input, expected) => {
    expect(parseValue(col("boolean"), input)).toEqual({ ok: true, value: expected });
  });

  it("rejects unknown boolean words", () => {
    expect(parseValue(col("boolean"), "maybe").ok).toBe(false);
  });

  it("matches select options case-insensitively and returns the canonical option", () => {
    const c = col("select", { options: ["Pro", "Free"] });
    expect(parseValue(c, "pro")).toEqual({ ok: true, value: "Pro" });
    const bad = parseValue(c, "Gold");
    expect(bad).toEqual({ ok: false, error: '"Gold" is not one of: Pro, Free' });
  });
});

describe("formatValue", () => {
  it("formats stored values for display/CSV", () => {
    expect(formatValue(null)).toBe("");
    expect(formatValue(undefined)).toBe("");
    expect(formatValue(true)).toBe("true");
    expect(formatValue(false)).toBe("false");
    expect(formatValue(1.5)).toBe("1.5");
    expect(formatValue("a")).toBe("a");
  });
});

describe("isEmptyInput", () => {
  it("treats null, undefined and whitespace as empty", () => {
    expect([null, undefined, "", "  "].every(isEmptyInput)).toBe(true);
    expect(isEmptyInput(0)).toBe(false);
    expect(isEmptyInput(false)).toBe(false);
  });
});

describe("slugifyKey", () => {
  it.each([
    ["Full name", "full_name"],
    ["Zalo / Phone", "zalo_phone"],
    ["1st contact", "c_1st_contact"],
    ["Ngày đăng ký", "ngay_ang_ky"],
    ["!!!", "column"],
  ])("%s -> %s", (input, expected) => {
    expect(slugifyKey(input)).toBe(expected);
  });
});
