import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Migration 0004 dropped the nf_ prefix from most tables; 0006 put it back on the view tables. Raw SQL that
// still names an old table only fails at runtime, so look for the old names in the source.
// Tables now: nf_databases, nf_columns, nf_views, nf_view_columns, nf_view_cell_values, nf_view_forms and
// nf_email_templates; the rest have no prefix.
const DROPPED = [
  "users",
  "workspaces",
  "workspace_members",
  "sessions",
  "records",
  "record_index",
  "jobs",
  "action_runs",
  "action_messages",
].map((t) => `nf_${t}`);
const OLD_NAME = new RegExp(`\\b(${DROPPED.join("|")})\\b`);
// The view tables without their prefix, as SQL identifiers: FROM/JOIN/INTO/UPDATE/TABLE views, `views`, "views".
const UNPREFIXED = /(\b(FROM|JOIN|INTO|UPDATE|TABLE)\s+|[`"])(views|view_columns|view_cell_values)\b(?!\.)/;
const ROOT = path.resolve(__dirname, "../..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx|mjs|js)$/.test(name) ? [full] : [];
  });
}

describe("table names after dropping the nf_ prefix", () => {
  const sources = [...files(path.join(ROOT, "src")), ...files(path.join(ROOT, "scripts")), ...files(path.join(ROOT, "tests"))].filter(
    (f) => f !== __filename,
  );

  it("finds source files to check", () => {
    expect(sources.length).toBeGreaterThan(20);
  });

  it("no source file uses a renamed table's old name (or a view table without nf_)", () => {
    const hits = sources.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((line, i) => (OLD_NAME.test(line) || UNPREFIXED.test(line) ? `${path.relative(ROOT, f)}:${i + 1}: ${line.trim()}` : null))
        .filter((x): x is string => x !== null),
    );
    expect(hits).toEqual([]);
  });
});
