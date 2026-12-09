import { describe, expect, it } from "vitest";
import { buildImportPreview } from "@/lib/import-preview";
import type { ColumnMatch } from "@/lib/header-match";

const MATCHES: ColumnMatch[] = [
  { key: "full_name", name: "Full name", header: "full-name" },
  { key: "email", name: "Email", header: "Email" },
  { key: "plan", name: "Plan", header: null },
  { key: "active", name: "Active", header: " Active " },
  { key: "score", name: "Score", header: null },
];

describe("buildImportPreview", () => {
  it("shows only columns found in the file, in the database's order, marking headers that differ from the name", () => {
    const p = buildImportPreview(MATCHES, []);
    expect(p.columns).toEqual([
      { key: "full_name", name: "Full name", header: "full-name", renamed: true },
      { key: "email", name: "Email", header: "Email", renamed: false },
      { key: "active", name: "Active", header: " Active ", renamed: false },
    ]);
    expect(p.missing).toEqual(["Plan", "Score"]);
    expect(p.rows).toEqual([]);
  });

  it("lays out the parsed values of each row in column order as text", () => {
    const p = buildImportPreview(MATCHES, [
      { full_name: "An", email: null, plan: null, active: true, score: null },
      { full_name: "Binh", email: "b@x.co", plan: "Pro", active: false, score: 3.5 },
    ]);
    expect(p.rows).toEqual([
      ["An", "", "true"],
      ["Binh", "b@x.co", "false"],
    ]);
  });

  it("handles a file where nothing matched", () => {
    expect(buildImportPreview([{ key: "a", name: "A", header: null }], [{ a: null }])).toEqual({ columns: [], missing: ["A"], rows: [[]] });
  });
});
