import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { parseCsvForDatabase, readCsvHeader, recordsToCsvChunk, templateCsv } from "@/lib/csv";
import type { Column } from "@/lib/types";

const COLUMNS: Column[] = [
  { id: tid(1), databaseId: tid(1), name: "Full name", key: "full_name", type: "text", required: true, options: [], position: 0, indexStatus: "none", indexError: null },
  { id: tid(2), databaseId: tid(1), name: "Email", key: "email", type: "email", required: false, options: [], position: 1, indexStatus: "none", indexError: null },
  { id: tid(3), databaseId: tid(1), name: "Plan", key: "plan", type: "select", required: false, options: ["Free", "Pro"], position: 2, indexStatus: "none", indexError: null },
  { id: tid(4), databaseId: tid(1), name: "Active", key: "active", type: "boolean", required: false, options: [], position: 3, indexStatus: "none", indexError: null },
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

  it("rejects repeated headers and missing required columns, on line 1", () => {
    const r = parseCsvForDatabase("Email,Nickname,email\na@b.co,x,a@b.co", COLUMNS);
    expect(r.ok).toBe(false);
    expect(r.rows).toEqual([]);
    expect(r.issues).toEqual([
      { row: 1, column: "Email", message: 'Headers "Email", "email" all match column "Email". Keep only one' },
      { row: 1, column: "Full name", message: 'Required column missing from the file: "Full name"' },
    ]);
  });

  it("ignores columns that aren't in the database and reports the matching", () => {
    const r = parseCsvForDatabase("Nickname,full-name,E-MAIL\nx,An,a@b.co", COLUMNS);
    expect(r.issues).toEqual([]);
    expect(r.rows).toEqual([{ full_name: "An", email: "a@b.co", plan: null, active: false }]);
    expect(r.ignored).toEqual(["Nickname"]);
    expect(r.columns).toEqual([
      { key: "full_name", name: "Full name", header: "full-name" },
      { key: "email", name: "Email", header: "E-MAIL" },
      { key: "plan", name: "Plan", header: null },
      { key: "active", name: "Active", header: null },
    ]);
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

  it("separates valid rows from invalid ones, keeping each bad row's line, cells and reasons", () => {
    const r = parseCsvForDatabase("Full name,Email,Plan\nAn,a@b.co,Pro\nBinh,bad,Gold\nChi,c@d.co,Free\n,x@y.co,\n", COLUMNS);
    expect(r.ok).toBe(false);
    expect(r.fileOk).toBe(true);
    expect(r.rows).toEqual([]); // a strict import gets nothing
    expect(r.validRows.map((x) => x.full_name)).toEqual(["An", "Chi"]);
    expect(r.invalidRows).toEqual([
      {
        line: 3,
        cells: ["Binh", "bad", "Gold"],
        errors: [
          { column: "Email", message: 'Email "bad" is not a valid email' },
          { column: "Plan", message: 'Plan "Gold" is not one of: Free, Pro' },
        ],
      },
      { line: 5, cells: ["", "x@y.co", ""], errors: [{ column: "Full name", message: "Full name is required" }] },
    ]);
    expect(r.header).toEqual(["Full name", "Email", "Plan"]);
  });

  it("ignores blank lines, counting them in line numbers but not in rows", () => {
    const r = parseCsvForDatabase("\nFull name,Email\n\nAn,a@b.co\n  ,  \nBinh,bad\n\n", COLUMNS);
    expect(r.totalRows).toBe(2);
    expect(r.validRows).toHaveLength(1);
    expect(r.invalidRows.map((x) => x.line)).toEqual([6]);
    expect(r.issues).toEqual([{ row: 6, column: "Email", message: 'Email "bad" is not a valid email' }]);
  });

  it("marks problems with the file itself so nothing can be imported, not even valid rows", () => {
    const missing = parseCsvForDatabase("Email\na@b.co\n", COLUMNS);
    expect(missing.fileOk).toBe(false);
    expect(missing.validRows).toEqual([]);
    const broken = parseCsvForDatabase('Full name,Email\n"An,a@b.co\n', COLUMNS);
    expect(broken.fileOk).toBe(false);
    expect(broken.issues[0].message).toMatch(/CSV format error/);
    expect(parseCsvForDatabase("", COLUMNS).fileOk).toBe(false);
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

describe("parseCsvForDatabase, positional", () => {
  const text = (name: string, key: string, position: number): Column => ({ ...COLUMNS[0], id: `draft-${position + 1}`, name, key, required: false, position });
  const cols = [text("Email", "email", 0), text("Email 2", "email_2", 1)];

  it("reads each header position into the column at that position, without matching names", () => {
    const r = parseCsvForDatabase("Email,EMAIL\na@x.com,b@x.com\n", cols, { positional: true });
    expect(r.ok).toBe(true);
    expect(r.validRows).toEqual([{ email: "a@x.com", email_2: "b@x.com" }]);
    expect(r.columns).toEqual([
      { key: "email", name: "Email", header: "Email" },
      { key: "email_2", name: "Email 2", header: "EMAIL" },
    ]);
    expect(r.ignored).toEqual([]);
  });

  it("still refuses rows with the wrong number of values", () => {
    const r = parseCsvForDatabase("Email,EMAIL\na@x.com\n", cols, { positional: true });
    expect(r.ok).toBe(false);
    expect(r.invalidRows[0].line).toBe(2);
  });
});

describe("readCsvHeader", () => {
  it.each([
    ["Name,Email\nAn,a@x.com", ["Name", "Email"]],
    ["\uFEFF\n\n Name ,\"Phone, mobile\"\n1,2", [" Name ", "Phone, mobile"]],
    ["", []],
    ["\n\n", []],
  ])("reads the first non-blank line of %j", (csv, header) => {
    expect(readCsvHeader(csv)).toEqual(header);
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
    const records = [{ id: tid(1), createdAt: "", data: { full_name: 'An "A", Jr', email: null, plan: "Pro", active: true } }];
    expect(recordsToCsvChunk(COLUMNS, records, true)).toBe(
      'Full name,Email,Plan,Active\r\n"An ""A"", Jr",,Pro,true\r\n',
    );
    expect(recordsToCsvChunk(COLUMNS, records, false)).toBe('"An ""A"", Jr",,Pro,true\r\n');
  });
});
