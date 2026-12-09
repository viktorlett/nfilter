import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "@/components/Logo";
import { en } from "@/i18n/messages/en";
import { vi } from "@/i18n/messages/vi";

/** Every string in a catalog, with its dotted key. */
function strings(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => strings(v, prefix ? `${prefix}.${k}` : k));
  return [];
}

// The product is written "nFilter" wherever people read it. "nfilter" stays only in technical names
// (package, database, cookies, file names, URLs), which never appear in the UI catalogs.
describe("brand name", () => {
  it("is nFilter", () => {
    expect(APP_NAME).toBe("nFilter");
  });

  for (const [locale, catalog] of [["en", en], ["vi", vi]] as const) {
    it(`${locale} catalog never writes the brand as "nfilter"`, () => {
      const wrong = strings(catalog).filter(([, s]) => /\bnfilter\b/i.test(s.replace(/\bnFilter\b/g, "")));
      expect(wrong).toEqual([]);
    });
  }

  it("the page title, login page and shell use nFilter", () => {
    const read = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8");
    expect(read("src/app/layout.tsx")).toContain('default: "nFilter"');
    for (const f of ["src/app/layout.tsx", "src/app/login/page.tsx", "src/components/AppShell.tsx"]) {
      expect(read(f), f).not.toMatch(/["'>]nfilter["'<]/);
    }
  });
});
