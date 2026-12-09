import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8");

// Tailwind 4's preflight gives buttons the default arrow cursor; the app shows the hand on everything clickable.
describe("pointer cursor", () => {
  const css = read("src/app/globals.css");
  const rule = (selector: string) => new RegExp(`${selector.replace(/[[\]()"=:]/g, "\\$&")}[^{}]*\\{[^}]*cursor: pointer`);

  it("globals.css gives clickable controls the pointer", () => {
    for (const sel of ['button:not(:disabled)', '[role="button"]', '[role="tab"]', "a[href]", "select:not(:disabled)", 'input[type="file"]']) {
      expect(css, sel).toMatch(rule(sel));
    }
  });

  it("disabled controls show not-allowed", () => {
    expect(css).toMatch(/button:disabled,[^{}]*\{\s*cursor: not-allowed/);
  });

  it("Button and IconButton keep not-allowed when disabled", () => {
    expect(read("src/components/ui.tsx").match(/disabled:cursor-not-allowed/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
