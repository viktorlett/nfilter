import { describe, expect, it } from "vitest";
import { isLocale, LOCALES, parseAcceptLanguage, resolveLocale } from "@/i18n/config";
import { operatorKey } from "@/i18n/keys";
import { en } from "@/i18n/messages/en";
import { vi } from "@/i18n/messages/vi";
import { formatCompact, formatDateTime, formatNumber, interpolate, translate, type MessageKey, type Messages } from "@/i18n/translate";
import { COLUMN_TYPES, OPERATORS_BY_TYPE } from "@/lib/types";

const catalogs: Record<string, Messages> = { en, vi };

/** Every leaf of a catalog as [dotted key, text]; plural forms appear as key.one / key.other. */
function leaves(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}
const placeholders = (text: string) => [...text.matchAll(/(?<!\{)\{(\w+)\}(?!\})/g)].map((m) => m[1]).sort();

describe("parseAcceptLanguage", () => {
  it("orders languages by q weight, keeping header order for ties", () => {
    expect(parseAcceptLanguage("en;q=0.8, vi-VN, vi;q=0.9, fr;q=0.8")).toEqual(["vi-vn", "vi", "en", "fr"]);
  });

  it("drops wildcards, q=0 and junk, and handles a missing header", () => {
    expect(parseAcceptLanguage("*, de;q=0, en;q=abc, ja")).toEqual(["ja"]);
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(undefined)).toEqual([]);
  });
});

describe("resolveLocale", () => {
  it("prefers a valid cookie over the header", () => {
    expect(resolveLocale("vi", "en-US,en")).toBe("vi");
    expect(resolveLocale("en", "vi")).toBe("en");
  });

  it("ignores an unknown cookie and falls back to the header's first supported base language", () => {
    expect(resolveLocale("fr", "fr-FR, vi-VN;q=0.9, en;q=0.5")).toBe("vi");
    expect(resolveLocale(undefined, "VI")).toBe("vi");
  });

  it("falls back to English when nothing matches", () => {
    expect(resolveLocale(undefined, "fr, de")).toBe("en");
    expect(resolveLocale(null, null)).toBe("en");
  });

  it("knows exactly the supported locales", () => {
    expect(LOCALES).toEqual(["en", "vi"]);
    expect(isLocale("vi")).toBe(true);
    expect(isLocale("vi-VN")).toBe(false);
    expect(isLocale(1)).toBe(false);
  });
});

describe("interpolate", () => {
  it("fills {name} placeholders and formats numbers for the locale", () => {
    expect(interpolate("en", "Import {count} rows into {name}", { count: 12345, name: "Leads" })).toBe("Import 12,345 rows into Leads");
    expect(interpolate("vi", "Nhập {count} dòng", { count: 12345 })).toBe("Nhập 12.345 dòng");
  });

  it("leaves {{column}} template tokens and unknown placeholders alone", () => {
    expect(interpolate("en", "Hello {{name}}, {missing} {name}", { name: "Ann" })).toBe("Hello {{name}}, {missing} Ann");
    expect(interpolate("en", "No vars {x}")).toBe("No vars {x}");
  });
});

describe("translate", () => {
  it("looks up nested keys in the given catalog", () => {
    expect(translate(en, "en", "home.title")).toBe("Databases");
    expect(translate(vi, "vi", "home.title")).toBe(vi.home.title);
    expect(translate(en, "en", "columnTypes.boolean")).toBe("Checkbox");
  });

  it("chooses the plural form from count with the locale's rules", () => {
    expect(translate(en, "en", "counts.rows", { count: 1 })).toBe("1 row");
    expect(translate(en, "en", "counts.rows", { count: 0 })).toBe("0 rows");
    expect(translate(en, "en", "counts.rows", { count: 2500 })).toBe("2,500 rows");
    // Vietnamese has a single plural form, so "other" is used even for 1.
    expect(translate(vi, "vi", "counts.rows", { count: 1 })).toBe(interpolate("vi", vi.counts.rows.other, { count: 1 }));
  });

  it("returns the key itself for an unknown key or a non-leaf key", () => {
    expect(translate(en, "en", "nope.missing" as MessageKey)).toBe("nope.missing");
    expect(translate(en, "en", "home" as MessageKey)).toBe("home");
  });
});

describe("catalogs", () => {
  it("vi has exactly the same keys as en", () => {
    expect(leaves(vi).map(([k]) => k).sort()).toEqual(leaves(en).map(([k]) => k).sort());
  });

  it("vi uses the same {placeholders} as en in every message", () => {
    const enText = new Map(leaves(en));
    const mismatched = leaves(vi).filter(([k, text]) => placeholders(text).join() !== placeholders(enText.get(k) ?? "").join());
    expect(mismatched).toEqual([]);
  });

  it.each(Object.keys(catalogs))("%s has no empty messages", (locale) => {
    expect(leaves(catalogs[locale]).filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("names every filter operator of every column type in both languages", () => {
    for (const type of COLUMN_TYPES) {
      for (const { op } of OPERATORS_BY_TYPE[type]) {
        const key = operatorKey(type, op);
        expect(translate(en, "en", key), key).not.toBe(key);
        expect(translate(vi, "vi", key), key).not.toBe(key);
      }
    }
    expect(operatorKey("phone", "starts_with")).toBe("operators.text.starts_with");
  });
});

describe("formatNumber / formatDateTime", () => {
  it("formats numbers with the locale's separators", () => {
    expect(formatNumber("en", 1234567.5)).toBe("1,234,567.5");
    expect(formatNumber("vi", 1234567.5)).toBe("1.234.567,5");
  });

  it("formats MySQL and ISO timestamps as a local date and time", () => {
    const en1 = formatDateTime("en", "2026-12-08 21:05:00");
    expect(en1).toMatch(/Dec 8, 2026/);
    expect(en1).toMatch(/9:05/);
    const vi1 = formatDateTime("vi", "2026-12-08T21:05");
    expect(vi1).toMatch(/2026/);
    expect(vi1).toMatch(/21:05/);
  });

  it("shortens big numbers for tight spaces", () => {
    expect(formatCompact("en", 186)).toBe("186");
    expect(formatCompact("en", 12480)).toBe("12.5K");
    expect(formatCompact("en", 3215)).toBe("3.2K");
    expect(formatCompact("vi", 12480)).toMatch(/^12,5/);
  });

  it("returns an unparseable value unchanged", () => {
    expect(formatDateTime("en", "not a date")).toBe("not a date");
  });
});
