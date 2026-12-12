import "server-only";
// Compiles a filter tree into a Drizzle SQL condition over the JSON `data` column of records
// (and, for a view's own columns, over nf_view_cell_values).
import { escape } from "mysql2";
import { and, or, sql, type SQL } from "drizzle-orm";
import { records } from "@/db/schema";
import { STR_LENGTH } from "./indexing";
import type { Column, FilterGroup, FilterNode, RowScope, SortRule } from "./types";
import { operatorSpec } from "./types";
import { badRequest } from "./errors";
import { KEY_RE } from "./values";
import { uuidSql } from "./uuid-sql";

const MAX_DEPTH = 4;

/** JSON path literal for a column key. Keys are restricted to [a-z0-9_] (KEY_RE) and escaped anyway. */
function jsonPath(key: string): SQL {
  if (!KEY_RE.test(key)) throw badRequest(`Invalid column key "${key}"`);
  return sql.raw(escape(`$."${key}"`));
}

/**
 * The column's JSON value for the current row. Database columns live in records.data; view columns live in
 * nf_view_cell_values (no row there means empty), read with a correlated lookup on the table's primary key.
 */
function rawValue(col: Column): SQL {
  if (col.viewId !== undefined) {
    return sql`(SELECT vcv.value FROM nf_view_cell_values vcv WHERE vcv.column_id = ${uuidSql(col.id)} AND vcv.record_id = ${records.id})`;
  }
  return sql`JSON_EXTRACT(${records.data}, ${jsonPath(col.key)})`;
}

/** Only database columns have a lookup index; a view column's values are never in record_index. */
const usesIndex = (col: Column) => col.indexStatus === "ready" && col.viewId === undefined;

function likeEscape(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const NUMBER_OPS = { equals: "=", not_equals: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;
const DATE_OPS = { equals: "=", before: "<", after: ">", on_or_before: "<=", on_or_after: ">=" } as const;

/**
 * Same conditions as the JSON versions below, but read from record_index (a typed, indexed copy of the
 * column), so MySQL doesn't have to parse every row's JSON. Returns undefined when an operator/value can't
 * be answered from the index; the caller then falls back to the JSON version.
 */
function compileIndexed(col: Column, node: Extract<FilterNode, { type: "condition" }>, values: string[], v: string): SQL | undefined {
  const inIndex = (cond: SQL) => sql`${records.id} IN (SELECT ri.record_id FROM record_index ri WHERE ri.column_id = ${uuidSql(col.id)} AND ${cond})`;
  const op = node.operator;

  if (op === "is_empty") return inIndex(col.type === "number" ? sql`ri.num IS NULL` : sql`ri.str IS NULL`);
  if (op === "is_not_empty") return inIndex(col.type === "number" ? sql`ri.num IS NOT NULL` : sql`ri.str IS NOT NULL`);

  if (col.type === "number") {
    const n = Number(v);
    if (op === "not_equals") return inIndex(sql`(ri.num IS NULL OR ri.num <> ${n})`);
    return inIndex(sql`ri.num ${sql.raw(NUMBER_OPS[op as keyof typeof NUMBER_OPS])} ${n}`);
  }
  if (col.type === "date") return inIndex(sql`ri.str ${sql.raw(DATE_OPS[op as keyof typeof DATE_OPS])} ${v}`);

  if (col.type === "select") {
    const list = (op === "is_any_of" || op === "is_none_of" ? values : [v]).map((x) => String(x).toLowerCase());
    if (list.some((x) => x.length > STR_LENGTH)) return undefined;
    const inList = sql`ri.str IN (${sql.join(list.map((x) => sql`${x}`), sql`, `)})`;
    return inIndex(op === "equals" || op === "is_any_of" ? inList : sql`(ri.str IS NULL OR NOT ${inList})`);
  }

  // text, email, phone. `str` holds the lowercased value cut to STR_LENGTH characters.
  const needle = v.toLowerCase();
  if (needle.length > STR_LENGTH) return undefined;
  switch (op) {
    case "equals":
      return needle.length < STR_LENGTH ? inIndex(sql`ri.str = ${needle}`) : undefined; // a cut-off value could look equal
    case "not_equals":
      return needle.length < STR_LENGTH ? inIndex(sql`(ri.str IS NULL OR ri.str <> ${needle})`) : undefined;
    case "starts_with":
      return inIndex(sql`ri.str LIKE ${`${likeEscape(needle)}%`}`);
    case "contains":
    case "not_contains":
    case "ends_with": {
      const pattern = op === "ends_with" ? `%${likeEscape(needle)}` : `%${likeEscape(needle)}%`;
      // Rows whose value was cut off (rare) are re-checked against the full value in the JSON.
      const full = sql`LOWER(JSON_UNQUOTE(JSON_EXTRACT(r.data, ${jsonPath(col.key)})))`;
      const matches = sql`(ri.str LIKE ${pattern} OR (ri.trunc = 1 AND ${full} LIKE ${pattern}))`;
      const from = sql`SELECT ri.record_id FROM record_index ri LEFT JOIN records r ON ri.trunc = 1 AND r.id = ri.record_id WHERE ri.column_id = ${uuidSql(col.id)}`;
      return op === "not_contains"
        ? sql`${records.id} IN (${from} AND (ri.str IS NULL OR NOT ${matches}))`
        : sql`${records.id} IN (${from} AND ${matches})`;
    }
  }
  return undefined;
}

function compileCondition(node: Extract<FilterNode, { type: "condition" }>, columns: Map<string, Column>): SQL | undefined {
  const col = columns.get(node.columnKey);
  if (!col || !KEY_RE.test(col.key)) throw badRequest(`Unknown column "${node.columnKey}" in filter`);
  const spec = operatorSpec(col.type, node.operator);
  if (!spec) throw badRequest(`Operator "${node.operator}" is not valid for ${col.type} column "${col.name}"`);

  const raw = rawValue(col);
  const str = sql`JSON_UNQUOTE(${raw})`;
  const isEmpty = sql`(${raw} IS NULL OR JSON_TYPE(${raw}) = 'NULL' OR ${str} = '')`;

  if (node.operator === "is_empty" || node.operator === "is_not_empty") {
    if (usesIndex(col)) {
      return compileIndexed(col, node, [], "");
    }
    return node.operator === "is_empty" ? isEmpty : sql`NOT ${isEmpty}`;
  }

  if (col.type === "boolean") {
    return node.operator === "is_true" ? sql`${str} = 'true'` : sql`COALESCE(${str}, 'false') <> 'true'`;
  }

  const values = Array.isArray(node.value) ? node.value : node.value === undefined ? [] : [node.value];
  // A condition that is still missing its value is ignored, like Notion does while you type.
  if (spec.input === "single" && (values.length === 0 || String(values[0]).trim() === "")) return undefined;
  if (spec.input === "multi" && values.length === 0) return undefined;
  const v = String(values[0] ?? "").trim();

  // Validate before choosing a plan so both plans reject the same inputs.
  if (col.type === "number" && !Number.isFinite(Number(v))) throw badRequest(`"${v}" is not a number for column "${col.name}"`);
  if (col.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`"${v}" is not a date (YYYY-MM-DD) for "${col.name}"`);
  if (usesIndex(col)) {
    const viaIndex = compileIndexed(col, node, values.map(String), v);
    if (viaIndex) return viaIndex;
  }

  if (col.type === "number") {
    const n = Number(v);
    const op = NUMBER_OPS[node.operator as keyof typeof NUMBER_OPS];
    const expr = sql`(JSON_TYPE(${raw}) IN ('INTEGER','UNSIGNED INTEGER','DOUBLE','DECIMAL') AND CAST(${str} AS DECIMAL(38,10)) ${sql.raw(op)} ${n})`;
    return node.operator === "not_equals" ? sql`(${isEmpty} OR ${expr})` : expr;
  }

  if (col.type === "date") {
    const op = DATE_OPS[node.operator as keyof typeof DATE_OPS];
    return sql`(JSON_TYPE(${raw}) = 'STRING' AND ${str} ${sql.raw(op)} ${v})`;
  }

  if (col.type === "select") {
    const multi = node.operator === "is_any_of" || node.operator === "is_none_of";
    const list = (multi ? values : [v]).map((x) => String(x).toLowerCase());
    const inList = sql`LOWER(${str}) IN (${sql.join(list.map((x) => sql`${x}`), sql`, `)})`;
    if (node.operator === "equals" || node.operator === "is_any_of") return inList;
    return sql`(${isEmpty} OR NOT ${inList})`;
  }

  // text, email, phone
  const lower = sql`LOWER(${str})`;
  const needle = v.toLowerCase();
  switch (node.operator) {
    case "contains":
      return sql`${lower} LIKE ${`%${likeEscape(needle)}%`}`;
    case "not_contains":
      return sql`(${raw} IS NULL OR ${lower} NOT LIKE ${`%${likeEscape(needle)}%`})`;
    case "equals":
      return sql`${lower} = ${needle}`;
    case "not_equals":
      return sql`(${raw} IS NULL OR ${lower} <> ${needle})`;
    case "starts_with":
      return sql`${lower} LIKE ${`${likeEscape(needle)}%`}`;
    case "ends_with":
      return sql`${lower} LIKE ${`%${likeEscape(needle)}`}`;
  }
  throw badRequest(`Unsupported operator "${node.operator}"`);
}

function compileNode(node: FilterNode, columns: Map<string, Column>, depth: number): SQL | undefined {
  if (node.type === "condition") return compileCondition(node, columns);
  if (depth > MAX_DEPTH) throw badRequest("Filter is nested too deeply");
  const parts = node.children.map((c) => compileNode(c, columns, depth + 1)).filter((x): x is SQL => x !== undefined);
  if (parts.length === 0) return undefined;
  return node.conjunction === "or" ? or(...parts) : and(...parts);
}

/** Returns the WHERE condition for a filter, or undefined when it matches every row. */
export function compileFilter(filter: FilterGroup | undefined, columns: Column[]): SQL | undefined {
  if (!filter) return undefined;
  return compileNode(filter, new Map(columns.map((c) => [c.key, c])), 0);
}

/**
 * ORDER BY expressions from JSON values. Empty values sort first when ascending and last when descending
 * (MySQL's natural NULL order), which lets an indexed column be read in order without a sort step.
 * Ties fall back to row id, in the direction of the first sort.
 */
export function compileSort(sorts: SortRule[] | undefined, columns: Column[]): SQL[] {
  const map = new Map(columns.map((c) => [c.key, c]));
  const out: SQL[] = [];
  for (const s of sorts ?? []) {
    const col = map.get(s.columnKey);
    if (!col) throw badRequest(`Unknown column "${s.columnKey}" in sort`);
    const v = sql`JSON_UNQUOTE(${rawValue(col)})`;
    const expr =
      col.type === "number" ? sql`CAST(NULLIF(${v}, 'null') AS DECIMAL(38,10))` : sql`NULLIF(NULLIF(LOWER(${v}), 'null'), '')`;
    out.push(s.direction === "desc" ? sql`${expr} DESC` : sql`${expr} ASC`);
  }
  // Ties follow the first sort's direction, so an index can be read in order without a separate sort step.
  out.push(sorts?.[0]?.direction === "desc" ? sql`${records.id} DESC` : sql`${records.id} ASC`);
  return out;
}

/** The first sort column when its index is ready: the grid can then read rows in index order. */
export function indexedSortColumn(sorts: SortRule[] | undefined, columns: Column[]) {
  const first = sorts?.[0];
  const col = first && columns.find((c) => c.key === first.columnKey);
  if (!first || !col || !usesIndex(col)) return null;
  return { col, direction: first.direction };
}

/**
 * Keeps a query inside a set of rows: those matching `scope.filter` (and its own outer scope), in
 * `scope.sorts` order, the first `scope.limit`. Compiles to `records.id IN (<first N ids>)`; the derived table
 * lets MySQL run ORDER BY … LIMIT inside IN. The inner query reads its own `records`, so it nests safely.
 */
export function compileScope(scope: RowScope, databaseId: string, columns: Column[]): SQL {
  const where = and(
    sql`${records.databaseId} = ${uuidSql(databaseId)}`,
    compileFilter(scope.filter, columns),
    scope.scope ? compileScope(scope.scope, databaseId, columns) : undefined,
  );
  const inner =
    scope.limit == null
      ? sql`SELECT ${records.id} AS id FROM ${records} WHERE ${where}`
      : sql`SELECT ${records.id} AS id FROM ${records} WHERE ${where} ORDER BY ${sql.join(compileSort(scope.sorts, columns), sql`, `)} LIMIT ${sql.raw(String(Math.max(0, Math.floor(scope.limit))))}`;
  return sql`${records.id} IN (SELECT id FROM (${inner}) AS ${sql.identifier(`scope_${depth(scope)}`)})`;
}

const depth = (s: RowScope): number => (s.scope ? 1 + depth(s.scope) : 0);
