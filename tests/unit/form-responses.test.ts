import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { guessColumnType, normalizeIdentifier, planResponses } from "@/lib/form-responses";
import type { Column } from "@/lib/types";

const col = (key: string, name: string, type: Column["type"] = "text", viewId?: string): Column => ({
  id: tid(1),
  databaseId: tid(1),
  name,
  key,
  type,
  required: false,
  options: [],
  position: 0,
  indexStatus: "none",
  indexError: null,
  ...(viewId ? { viewId } : {}),
});

const EMAIL = col("email", "Email", "email");
const DB = [col("full_name", "Full name"), EMAIL];
const VIEW = [col("rating", "Rating", "number", tid(7))];
const plan = (csv: string, extra: Partial<Parameters<typeof planResponses>[1]> = {}) =>
  planResponses(csv, { identifier: EMAIL, viewColumns: VIEW, databaseColumns: DB, createColumns: true, provider: "google", ...extra });

describe("planResponses", () => {
  it("reads a Google Forms export: Email Address identifies, Timestamp orders, questions become answers", () => {
    const p = plan(
      "Timestamp,Email Address,Rating,Would you come again?,Full name\n" +
        "12/9/2026 10:00:00,b@x.co,4,yes,B\n" +
        "12/8/2026 09:00:00,A@X.co ,5,no,A\n",
    );
    expect(p.fileOk).toBe(true);
    expect(p.identifierHeader).toBe("Email Address");
    expect(p.timestampHeader).toBe("Timestamp");
    expect(p.answers.map((a) => [a.header, a.key, a.type, a.isNew])).toEqual([
      ["Rating", "rating", "number", false],
      ["Would you come again?", null, "boolean", true],
    ]);
    expect(p.ignored).toEqual(["Full name"]); // a database column: responses never change database values
    expect(p.rows.map((r) => r.identifier)).toEqual(["A@X.co ", "b@x.co"]); // oldest first
  });

  it("reads a Microsoft Forms export: Email identifies, ID/Start/Name are not answers", () => {
    const p = plan("ID,Start time,Completion time,Email,Name,Rating\n1,1/2/26 9:00,1/2/26 9:01,a@x.co,An,3\n", { provider: "microsoft" });
    expect(p.fileOk).toBe(true);
    expect(p.identifierHeader).toBe("Email");
    expect(p.timestampHeader).toBe("Completion time");
    expect(p.answers.map((a) => a.header)).toEqual(["Rating"]);
    expect(p.ignored).toEqual(["ID", "Start time", "Name"]);
  });

  it("without createColumns, new questions are ignored", () => {
    const p = plan("Email,Rating,Comment\na@x.co,4,great\n", { createColumns: false });
    expect(p.answers.map((a) => a.header)).toEqual(["Rating"]);
    expect(p.ignored).toEqual(["Comment"]);
  });

  it("keeps file order when times can't be read", () => {
    const p = plan("Timestamp,Email,Rating\nlater,b@x.co,1\nsoon,a@x.co,2\n");
    expect(p.rows.map((r) => r.line)).toEqual([2, 3]);
  });

  it("needs a column that identifies the row", () => {
    const p = plan("Name,Rating\nAn,4\n");
    expect(p.fileOk).toBe(false);
    expect(p.issues[0]).toMatch(/add a "Email" column/);
    expect(plan("").fileOk).toBe(false);
  });

  it("refuses to go over the view column limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Q${i}`);
    const p = plan(`Email,${many.join(",")}\na@x.co,${many.map(() => "x").join(",")}\n`);
    expect(p.fileOk).toBe(false);
    expect(p.issues.join()).toMatch(/at most 20/);
  });
});

describe("guessColumnType", () => {
  it("guesses number, date and checkbox only when every answer fits", () => {
    expect(guessColumnType(["1", "2.5", ""])).toBe("number");
    expect(guessColumnType(["2026-01-02", "2026-12-31"])).toBe("date");
    expect(guessColumnType(["Yes", "no"])).toBe("boolean");
    expect(guessColumnType(["1", "maybe"])).toBe("text");
    expect(guessColumnType(["", " "])).toBe("text");
  });
});

describe("normalizeIdentifier", () => {
  it("ignores case and surrounding spaces", () => {
    expect(normalizeIdentifier("  An@Example.COM ")).toBe("an@example.com");
    expect(normalizeIdentifier(null)).toBe("");
  });
});
