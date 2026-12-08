import { describe, expect, it } from "vitest";
import { compileFilter, compileSort } from "@/lib/filters";
import { HttpError } from "@/lib/errors";
import { OPERATORS_BY_TYPE, type Column, type ColumnType, type FilterGroup, type Operator } from "@/lib/types";

let nextId = 1;
const column = (key: string, type: ColumnType, options: string[] = []): Column => ({
  id: nextId++,
  databaseId: 1,
  name: key.toUpperCase(),
  key,
  type,
  required: false,
  options,
  position: 0,
});

const COLUMNS = [
  column("name", "text"),
  column("amount", "number"),
  column("joined", "date"),
  column("active", "boolean"),
  column("plan", "select", ["Free", "Pro"]),
  column("email", "email"),
];

const group = (conjunction: "and" | "or", ...children: FilterGroup["children"]): FilterGroup => ({
  type: "group",
  conjunction,
  children,
});
const c = (columnKey: string, operator: Operator, value?: string | string[]) => ({
  type: "condition" as const,
  columnKey,
  operator,
  value,
});

const placeholders = (sql: string) => (sql.match(/\?/g) ?? []).length;

describe("compileFilter", () => {
  it("returns 1=1 for no filter or an empty group", () => {
    expect(compileFilter(undefined, COLUMNS)).toEqual({ sql: "1=1", params: [] });
    expect(compileFilter(group("and"), COLUMNS)).toEqual({ sql: "1=1", params: [] });
  });

  it("uses a JSON path literal for the column and passes the value as a parameter", () => {
    const out = compileFilter(group("and", c("name", "contains", "An")), COLUMNS);
    expect(out.sql).toContain(`JSON_EXTRACT(data, '$.\\"name\\"')`);
    expect(out.params).toEqual(["%an%"]);
  });

  it("escapes LIKE wildcards in the search text", () => {
    const out = compileFilter(group("and", c("name", "starts_with", "100%_")), COLUMNS);
    expect(out.params).toEqual(["100\\%\\_%"]);
  });

  it("joins children with the group's conjunction and supports nesting", () => {
    const out = compileFilter(
      group("or", c("plan", "equals", "Pro"), group("and", c("amount", "gt", "10"), c("active", "is_true"))),
      COLUMNS,
    );
    expect(out.sql).toMatch(/^\(.* OR \(.* AND .*\)\)$/);
    expect(out.params).toEqual(["pro", 10]);
  });

  it("skips conditions that are still missing their value", () => {
    expect(compileFilter(group("and", c("name", "contains", "")), COLUMNS)).toEqual({ sql: "1=1", params: [] });
    expect(compileFilter(group("and", c("plan", "is_any_of", [])), COLUMNS)).toEqual({ sql: "1=1", params: [] });
  });

  // Every operator for every type must produce SQL whose placeholders match its params.
  const sample: Record<ColumnType, string | string[]> = {
    text: "x",
    email: "x",
    phone: "1",
    number: "5",
    date: "2025-01-01",
    boolean: "",
    select: "Pro",
  };
  for (const col of COLUMNS) {
    for (const { op, input } of OPERATORS_BY_TYPE[col.type]) {
      it(`${col.type} ${op}: placeholders match params`, () => {
        const value = input === "multi" ? ["Pro", "Free"] : input === "single" ? sample[col.type] : undefined;
        const out = compileFilter(group("and", c(col.key, op, value)), COLUMNS);
        expect(out.sql).not.toBe("1=1");
        expect(placeholders(out.sql)).toBe(out.params.length);
      });
    }
  }

  it("rejects unknown columns", () => {
    expect(() => compileFilter(group("and", c("nope", "equals", "x")), COLUMNS)).toThrow(HttpError);
  });

  it("rejects operators that don't fit the column type", () => {
    expect(() => compileFilter(group("and", c("plan", "gt", "1")), COLUMNS)).toThrow(/not valid/);
  });

  it("rejects invalid numbers and dates", () => {
    expect(() => compileFilter(group("and", c("amount", "gt", "abc")), COLUMNS)).toThrow(/not a number/);
    expect(() => compileFilter(group("and", c("joined", "before", "01/02/2025")), COLUMNS)).toThrow(/not a date/);
  });

  it("rejects filters nested too deeply", () => {
    let g: FilterGroup = group("and", c("name", "contains", "a"));
    for (let i = 0; i < 6; i++) g = group("and", g);
    expect(() => compileFilter(g, COLUMNS)).toThrow(/too deeply/);
  });
});

describe("compileSort", () => {
  it("falls back to id order", () => {
    expect(compileSort([], COLUMNS)).toEqual({ sql: "id ASC", params: [] });
  });

  it("sorts numbers numerically, empties last, then by id", () => {
    const out = compileSort([{ columnKey: "amount", direction: "desc" }], COLUMNS);
    expect(out.sql).toContain("AS DECIMAL(38,10)");
    expect(out.sql).toMatch(/IS NULL ASC, .* DESC, id ASC$/);
  });

  it("rejects unknown sort columns", () => {
    expect(() => compileSort([{ columnKey: "nope", direction: "asc" }], COLUMNS)).toThrow(/Unknown column/);
  });
});
