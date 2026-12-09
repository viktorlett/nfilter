import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { skippedReason, skippedRowsCsv } from "@/lib/skipped-rows";

const rows = [
  {
    line: 3,
    cells: ["An", "not-an-email", "Gold"],
    errors: [
      { column: "Email", message: 'Email "not-an-email" is not a valid email' },
      { column: "Plan", message: 'Plan "Gold" is not one of: Free, Pro' },
    ],
  },
  { line: 7, cells: ["Bình, Jr.", "b@x.co"], errors: [{ message: "Expected 3 values but found 2" }] },
];

describe("skippedReason", () => {
  it("joins every reason of a row", () => {
    expect(skippedReason(rows[0])).toBe('Email "not-an-email" is not a valid email; Plan "Gold" is not one of: Free, Pro');
  });
});

describe("skippedRowsCsv", () => {
  const csv = skippedRowsCsv(["Full name", "E-mail", "Plan"], rows);

  it("starts with a BOM and keeps the file's own header, adding an error column", () => {
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1).split("\r\n")[0]).toBe("Full name,E-mail,Plan,error");
  });

  it("keeps the original values, quoting where needed, and pads short rows", () => {
    expect(Papa.parse<string[]>(csv.slice(1)).data).toEqual([
      ["Full name", "E-mail", "Plan", "error"],
      ["An", "not-an-email", "Gold", 'Email "not-an-email" is not a valid email; Plan "Gold" is not one of: Free, Pro'],
      ["Bình, Jr.", "b@x.co", "", "Expected 3 values but found 2"],
    ]);
  });

  it("cuts rows that are longer than the header", () => {
    const out = skippedRowsCsv(["A"], [{ line: 2, cells: ["1", "2", "3"], errors: [{ message: "too many" }] }]);
    expect(Papa.parse<string[]>(out.slice(1)).data).toEqual([
      ["A", "error"],
      ["1", "too many"],
    ]);
  });

  it("is just the header when nothing was skipped", () => {
    expect(skippedRowsCsv(["A", "B"], []).replace(/\r\n$/, "")).toBe("\uFEFFA,B,error");
  });
});
