import { describe, expect, it } from "vitest";
import { parseCsvForDatabase, recordsToCsvChunk, templateCsv } from "@/lib/csv";
import type { Column } from "@/lib/types";

const COLUMNS: Column[] = [
  { id: 1, databaseId: 1, name: "Full name", key: "full_name", type: "text", required: true, options: [], position: 0 },
  { id: 2, databaseId: 1, name: "Email", key: "email", type: "email", required: false, options: [], position: 1 },
  { id: 3, databaseId: 1, name: "Plan", key: "plan", type: "select", required: false, options: ["Free", "Pro"], position: 2 },
  { id: 4, databaseId: 1, name: "Active", key: "active", type: "boolean", required: false, options: [], position: 3 },
];

describe("parseCsvForDatabase", () => {
  it("accepts a valid file with headers in any order and case, and fills missing optional columns", () => {
    const csv = "﻿plan,FULL NAME\r\npro,An\r\n,Binh\r\n";
    const r = parseCsvForDatabase(csv, COLUMNS);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.totalRows).toBe(2);
    expect(r.rows).toEqual([
      { plan: "Pro", full_name: "An", email: null, active: false },
      { plan: null, full_name: "Binh", email: null, active: false },
    ]);
  });

  it("matches headers by column key too", () => {
    expect(parseCsvForDatabase("full_name,email\nAn,a@b.co", COLUMNS).ok).toBe(true);
  });

  it("rejects unknown and duplicate headers and missing required columns", () => {
    const r = parseCsvForDatabase("Email,Nickname,email\na@b.co,x,a@b.co", COLUMNS);
    expect(r.ok).toBe(false);
    expect(r.rows).toEqual([]);
    const messages = r.issues.map((i) => i.message);
    expect(messages).toContain('Header "Nickname" (column 2) is not defined in this database');
    expect(messages).toContain('Column "Email" appears more than once');
    expect(messages).toContain('Required column "Full name" is missing');
  });

  it("reports every invalid cell with its line number and imports nothing", () => {
    const r = parseCsvForDatabase("Full name,Email,Plan\nAn,bad,Pro\n,a@b.co,Gold\nChi,c@d.co,Free", COLUMNS);
    expect(r.ok).toBe(false);
    expect(r.rows).toEqual([]);
    expect(r.issues).toEqual([
      { row: 2, column: "Email", message: 'Email "bad" is not a valid email' },
      { row: 3, column: "Full name", message: "Full name is required" },
      { row: 3, column: "Plan", message: 'Plan "Gold" is not one of: Free, Pro' },
    ]);
  });

  it("flags rows with the wrong number of values", () => {
    const r = parseCsvForDatabase("Full name,Email\nAn\n", COLUMNS);
    expect(r.issues[0]).toMatchObject({ row: 2, message: "Expected 2 values but found 1" });
  });

  it("accepts a single-column file (no delimiter to detect)", () => {
    const r = parseCsvForDatabase("Full name\nAn\nBinh\n", COLUMNS);
    expect(r.issues).toEqual([]);
    expect(r.rows.map((x) => x.full_name)).toEqual(["An", "Binh"]);
  });

  it("rejects an empty file", () => {
    expect(parseCsvForDatabase("", COLUMNS).issues[0].message).toMatch(/empty/);
  });

  it("stops collecting problems after 200", () => {
    const body = Array.from({ length: 300 }, () => "An,bad").join("\n");
    const r = parseCsvForDatabase(`Full name,Email\n${body}`, COLUMNS);
    expect(r.issues.at(-1)?.message).toBe("Stopped after 200 problems");
  });
});

describe("templateCsv", () => {
  it("has the column names as headers and an example row", () => {
    const [header, example] = templateCsv(COLUMNS).split(/\r?\n/);
    expect(header).toBe("Full name,Email,Plan,Active");
    expect(example).toBe("Example Full name,jane@example.com,Free,true");
    expect(parseCsvForDatabase(templateCsv(COLUMNS), COLUMNS).ok).toBe(true);
  });
});

describe("recordsToCsvChunk", () => {
  it("writes headers once and quotes values that need it", () => {
    const records = [{ id: 1, createdAt: "", data: { full_name: 'An "A", Jr', email: null, plan: "Pro", active: true } }];
    expect(recordsToCsvChunk(COLUMNS, records, true)).toBe(
      'Full name,Email,Plan,Active\r\n"An ""A"", Jr",,Pro,true\r\n',
    );
    expect(recordsToCsvChunk(COLUMNS, records, false)).toBe('"An ""A"", Jr",,Pro,true\r\n');
  });
});
