import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { matchHeaders, normalizeHeader } from "@/lib/header-match";
import type { Column } from "@/lib/types";

const col = (n: number, name: string, key: string, required = false): Column => ({
  id: tid(n), databaseId: tid(1), name, key, type: "text", required, options: [], position: n, indexStatus: "none", indexError: null,
});
const COLUMNS = [col(1, "Full Name", "full_name", true), col(2, "Email", "email"), col(3, "Thành phố", "thanh_pho")];
const keysOf = (r: ReturnType<typeof matchHeaders>) => r.byPosition.map((c) => c?.key ?? null);

describe("normalizeHeader", () => {
  it.each([
    ["Full Name", "full name"],
    ["full_name", "full name"],
    ["FULL-NAME", "full name"],
    ["  Full   Name. ", "full name"],
    ["﻿Email", "email"],
    ["Thành phố", "thanh pho"],
    ["THÀNH_PHỐ", "thanh pho"],
    ["Địa chỉ (nhà)", "dia chi nha"],
    ["Café", "cafe"],
    ["___", ""],
  ])("%j -> %j", (input, expected) => {
    expect(normalizeHeader(input)).toBe(expected);
  });
});

describe("matchHeaders", () => {
  it("matches in any order, by name or key, ignoring case, accents and separators", () => {
    const r = matchHeaders(["thanh pho", "EMAIL", "full-name"], COLUMNS);
    expect(keysOf(r)).toEqual(["thanh_pho", "email", "full_name"]);
    expect(r.issues).toEqual([]);
    expect(r.ignored).toEqual([]);
    expect(r.columns).toEqual([
      { key: "full_name", name: "Full Name", header: "full-name" },
      { key: "email", name: "Email", header: "EMAIL" },
      { key: "thanh_pho", name: "Thành phố", header: "thanh pho" },
    ]);
  });

  it("matches when only the separators differ, as a last resort", () => {
    expect(keysOf(matchHeaders(["E-mail", "FullName"], COLUMNS))).toEqual(["email", "full_name"]);
  });

  it("matches the column key exactly", () => {
    expect(keysOf(matchHeaders(["full_name", "thanh_pho"], COLUMNS))).toEqual(["full_name", "thanh_pho"]);
  });

  it("ignores headers that match no column and blank headers, listing only named ones", () => {
    const r = matchHeaders(["Full Name", "Nickname", "", "Notes"], COLUMNS);
    expect(keysOf(r)).toEqual(["full_name", null, null, null]);
    expect(r.ignored).toEqual(["Nickname", "Notes"]);
    expect(r.issues).toEqual([]);
  });

  it("is fine with missing optional columns and names missing required ones", () => {
    expect(matchHeaders(["Full Name"], COLUMNS).issues).toEqual([]);
    const two = [col(1, "Name", "name", true), col(2, "Phone", "phone", true), col(3, "Email", "email")];
    expect(matchHeaders(["Email"], two).issues).toEqual([
      { column: "Name, Phone", message: 'Required columns missing from the file: "Name", "Phone"' },
    ]);
    expect(matchHeaders(["Email", "Phone"], two).issues[0].message).toBe('Required column missing from the file: "Name"');
  });

  it("reports two headers that match the same column instead of picking one", () => {
    const r = matchHeaders(["Email", "e-mail", "E MAIL", "Full Name"], [col(1, "E-mail", "email"), col(2, "Full Name", "full_name")]);
    expect(r.issues).toEqual([
      { column: "E-mail", message: 'Headers "Email", "e-mail", "E MAIL" all match column "E-mail". Keep only one' },
    ]);
    expect(keysOf(r)).toEqual([null, null, null, "full_name"]);
  });

  it("reports a header that fits several columns equally well", () => {
    const cols = [col(1, "Tên", "ten_1"), col(2, "Ten", "ten_2")];
    const r = matchHeaders(["TEN"], cols);
    expect(r.byPosition).toEqual([null]);
    expect(r.issues).toEqual([
      { column: "TEN", message: 'Header "TEN" (column 1) could be any of: "Tên", "Ten". Rename it to match one exactly' },
    ]);
  });

  it("prefers an exact name over an exact key over a normalized match", () => {
    // Column A's name equals column B's key: the exact name wins.
    const cols = [col(1, "code", "a"), col(2, "Code name", "code")];
    expect(keysOf(matchHeaders(["code"], cols))).toEqual(["a"]);
    // An exact key beats another column's normalized name.
    const cols2 = [col(1, "Ten", "x"), col(2, "Other", "tên")];
    expect(keysOf(matchHeaders(["tên"], cols2))).toEqual(["tên"]);
    // An exact accented name beats the unaccented twin that only matches after normalizing.
    expect(keysOf(matchHeaders(["Tên"], [col(1, "Tên", "ten_1"), col(2, "Ten", "ten_2")]))).toEqual(["ten_1"]);
  });

  it("matches a header that still carries a BOM", () => {
    expect(keysOf(matchHeaders(["﻿Full Name"], COLUMNS))).toEqual(["full_name"]);
  });
});
