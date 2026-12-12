import { sql, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { uuidToBytes } from "@/lib/uuid";
import { compileFilter as compileFilterSql, compileScope, compileSort as compileSortSql, indexedSortColumn } from "@/lib/filters";
import { HttpError } from "@/lib/errors";
import { OPERATORS_BY_TYPE, type Column, type ColumnType, type FilterGroup, type Operator } from "@/lib/types";

let nextId = 1;
const column = (key: string, type: ColumnType, options: string[] = [], indexStatus: Column["indexStatus"] = "none"): Column => ({
  id: tid(nextId++),
  databaseId: tid(1),
  name: key.toUpperCase(),
  key,
  type,
  required: false,
  options,
  position: 0,
  indexStatus,
  indexError: null,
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

// Render Drizzle SQL to the exact query text and parameters MySQL receives.
const dialect = new MySqlDialect();
const render = (q: SQL | undefined) => (q ? dialect.sqlToQuery(q) : { sql: "1=1", params: [] as unknown[] });
const compileFilter = (f: FilterGroup | undefined, cols: Column[]) => render(compileFilterSql(f, cols));
const compileSort = (s: Parameters<typeof compileSortSql>[0], cols: Column[]) =>
  render(sql.join(compileSortSql(s, cols), sql`, `));

const sample: Record<ColumnType, string | string[]> = {
  text: "x",
  email: "x",
  phone: "1",
  number: "5",
  date: "2025-01-01",
  boolean: "",
  select: "Pro",
};

const placeholders = (sql: string) => (sql.match(/\?/g) ?? []).length;

describe("compileFilter", () => {
  it("returns 1=1 for no filter or an empty group", () => {
    expect(compileFilter(undefined, COLUMNS)).toEqual({ sql: "1=1", params: [] });
    expect(compileFilter(group("and"), COLUMNS)).toEqual({ sql: "1=1", params: [] });
  });

  it("uses a JSON path literal for the column and passes the value as a parameter", () => {
    const out = compileFilter(group("and", c("name", "contains", "An")), COLUMNS);
    expect(out.sql).toContain(`JSON_EXTRACT(\`records\`.\`data\`, '$.\\"name\\"')`);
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
    expect(out.sql).toMatch(/^\(.* or \(.* and .*\)\)$/i);
    expect(out.params).toEqual(["pro", 10]);
  });

  it("skips conditions that are still missing their value", () => {
    expect(compileFilter(group("and", c("name", "contains", "")), COLUMNS)).toEqual({ sql: "1=1", params: [] });
    expect(compileFilter(group("and", c("plan", "is_any_of", [])), COLUMNS)).toEqual({ sql: "1=1", params: [] });
  });

  // Every operator for every type must produce SQL whose placeholders match its params.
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
    expect(compileSort([], COLUMNS)).toMatchObject({ sql: "`records`.`id` ASC", params: [] });
  });

  it("sorts numbers numerically then by id, using MySQL's natural NULL order", () => {
    const out = compileSort([{ columnKey: "amount", direction: "desc" }], COLUMNS);
    expect(out.sql).toContain("AS DECIMAL(38,10)");
    expect(out.sql).toMatch(/ DESC, `records`.`id` DESC$/); // ties follow the sort direction
    expect(out.sql).not.toContain("IS NULL");
  });

  it("rejects unknown sort columns", () => {
    expect(() => compileSort([{ columnKey: "nope", direction: "asc" }], COLUMNS)).toThrow(/Unknown column/);
  });
});

describe("indexedSortColumn", () => {
  const ready = [column("amount", "number", [], "ready"), column("name", "text", [], "building")];
  it("returns the first sort column only when its index is ready", () => {
    expect(indexedSortColumn([{ columnKey: "amount", direction: "desc" }], ready)).toMatchObject({ direction: "desc" });
    expect(indexedSortColumn([{ columnKey: "name", direction: "asc" }], ready)).toBeNull();
    expect(indexedSortColumn([{ columnKey: "name", direction: "asc" }, { columnKey: "amount", direction: "asc" }], ready)).toBeNull();
    expect(indexedSortColumn([], ready)).toBeNull();
  });
});

// Indexed columns are answered from record_index instead of the JSON document.
describe("compileFilter with ready indexes", () => {
  const INDEXED = [
    column("name", "text", [], "ready"),
    column("amount", "number", [], "ready"),
    column("joined", "date", [], "ready"),
    column("active", "boolean"),
    column("plan", "select", ["Free", "Pro"], "ready"),
    column("email", "email", [], "ready"),
  ];

  for (const col of INDEXED.filter((c) => c.indexStatus === "ready")) {
    for (const { op, input } of OPERATORS_BY_TYPE[col.type]) {
      it(`${col.type} ${op} reads record_index and placeholders match params`, () => {
        const value = input === "multi" ? ["Pro", "Free"] : input === "single" ? sample[col.type] : undefined;
        const out = compileFilter(group("and", c(col.key, op, value)), INDEXED);
        expect(out.sql).toContain("record_index");
        expect(placeholders(out.sql)).toBe(out.params.length);
      });
    }
  }

  it("does not use the index while it is still building", () => {
    const building = [column("name", "text", [], "building")];
    expect(compileFilter(group("and", c("name", "equals", "x")), building).sql).not.toContain("record_index");
  });

  it("falls back to JSON for values too long for the index key", () => {
    const long = "x".repeat(255);
    expect(compileFilter(group("and", c("name", "equals", long)), INDEXED).sql).not.toContain("record_index");
    expect(compileFilter(group("and", c("name", "equals", "x".repeat(254))), INDEXED).sql).toContain("record_index");
    expect(compileFilter(group("and", c("name", "contains", "x".repeat(300))), INDEXED).sql).not.toContain("record_index");
  });

  it("re-checks values that were cut off in the index when searching inside text", () => {
    const out = compileFilter(group("and", c("name", "contains", "ng")), INDEXED);
    expect(out.sql).toContain("ri.trunc = 1");
    expect(compileFilter(group("and", c("name", "starts_with", "ng")), INDEXED).sql).not.toContain("ri.trunc");
  });

  it("still validates numbers and dates the same way", () => {
    expect(() => compileFilter(group("and", c("amount", "gt", "abc")), INDEXED)).toThrow(/not a number/);
    expect(() => compileFilter(group("and", c("joined", "before", "1/2/2025")), INDEXED)).toThrow(/not a date/);
  });
});

// View columns live in nf_view_cell_values, not in records.data.
describe("view columns", () => {
  const stage: Column = { ...column("stage", "text"), id: tid(77), viewId: tid(5) };
  const score: Column = { ...column("score", "number"), id: tid(78), viewId: tid(5), indexStatus: "ready" };

  it("filters read the view's cell for the row, never the JSON document or the lookup index", () => {
    const out = compileFilter(group("and", c("stage", "equals", "Won"), c("score", "gt", "3")), [...COLUMNS, stage, score]);
    expect(out.sql).toContain("(SELECT vcv.value FROM nf_view_cell_values vcv WHERE vcv.column_id = ? AND vcv.record_id = `records`.`id`)");
    expect(out.sql).not.toContain("record_index");
    expect(out.sql).not.toContain('$.\\"stage\\"');
    expect(out.params).toEqual([uuidToBytes(tid(77)), "won", uuidToBytes(tid(78)), uuidToBytes(tid(78)), 3]);
    expect(placeholders(out.sql)).toBe(out.params.length);
  });

  it("is_empty treats a missing cell as empty", () => {
    const out = compileFilter(group("and", c("stage", "is_empty")), [stage]);
    expect(out.sql).toMatch(/^\(\(SELECT vcv\.value .*\) IS NULL OR/);
  });

  it("sorts by the view's cell and never via an index", () => {
    const out = compileSort([{ columnKey: "score", direction: "desc" }], [score]);
    expect(out.sql).toContain("nf_view_cell_values");
    expect(indexedSortColumn([{ columnKey: "score", direction: "desc" }], [{ ...score, indexStatus: "none" }])).toBeNull();
  });
});

describe("compileScope", () => {
  const plan = group("and", c("plan", "equals", "Pro"));

  it("keeps the first N ids of the filter in sort order, through a derived table", () => {
    const q = render(compileScope({ filter: plan, sorts: [{ columnKey: "amount", direction: "desc" }], limit: 500 }, tid(7), COLUMNS));
    expect(q.sql).toMatch(/^`records`\.`id` in \(select id from \(select `records`\.`id` as id from `records` where/i);
    expect(q.sql).toMatch(/order by .* desc, `records`\.`id` desc limit 500\) as `scope_0`\)$/i);
    expect(q.params).toContainEqual(uuidToBytes(tid(7)));
    expect(q.params).toContain("pro");
  });

  it("without a limit only filters, and nests an outer scope", () => {
    const q = render(compileScope({ filter: plan, sorts: [], limit: null, scope: { filter: group("and"), sorts: [], limit: 10 } }, tid(1), COLUMNS));
    expect(q.sql).not.toMatch(/limit 10\) as `scope_1`/i);
    expect(q.sql).toMatch(/limit 10\) as `scope_0`\)+ as `scope_1`\)$/i);
    expect(q.sql.match(/limit/gi)).toHaveLength(1);
  });

  it("orders by id when there are no sorts, so the first N are always the same rows", () => {
    expect(render(compileScope({ filter: group("and"), sorts: [], limit: 3 }, tid(1), COLUMNS)).sql).toMatch(/order by `records`\.`id` asc limit 3/i);
  });
});
