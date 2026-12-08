import "server-only";
import { escape } from "mysql2";
// Compiles a filter tree into a parameterized MySQL WHERE clause over the JSON `data` column.
import type { Column, FilterGroup, FilterNode, SortRule } from "./types";
import { operatorSpec } from "./types";
import { badRequest } from "./errors";
import { KEY_RE } from "./values";

interface Sql {
  sql: string;
  params: unknown[];
}

const MAX_DEPTH = 4;

/** JSON path literal for a column key. Keys are restricted to [a-z0-9_] (KEY_RE) and escaped anyway. */
const path = (key: string) => {
  if (!KEY_RE.test(key)) throw badRequest(`Invalid column key "${key}"`);
  return escape(`$."${key}"`);
};

function likeEscape(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function compileCondition(node: Extract<FilterNode, { type: "condition" }>, columns: Map<string, Column>): Sql | null {
  const col = columns.get(node.columnKey);
  if (!col || !KEY_RE.test(col.key)) throw badRequest(`Unknown column "${node.columnKey}" in filter`);
  const spec = operatorSpec(col.type, node.operator);
  if (!spec) throw badRequest(`Operator "${node.operator}" is not valid for ${col.type} column "${col.name}"`);

  const raw = `JSON_EXTRACT(data, ${path(col.key)})`;
  const str = `JSON_UNQUOTE(${raw})`;
  const isEmpty = `(${raw} IS NULL OR JSON_TYPE(${raw}) = 'NULL' OR ${str} = '')`;

  if (node.operator === "is_empty") return { sql: isEmpty, params: [] };
  if (node.operator === "is_not_empty") return { sql: `NOT ${isEmpty}`, params: [] };

  if (col.type === "boolean") {
    return node.operator === "is_true"
      ? { sql: `${str} = 'true'`, params: [] }
      : { sql: `COALESCE(${str}, 'false') <> 'true'`, params: [] };
  }

  const values = Array.isArray(node.value) ? node.value : node.value === undefined ? [] : [node.value];
  // A condition that is still missing its value is ignored, like Notion does while you type.
  if (spec.input === "single" && (values.length === 0 || String(values[0]).trim() === "")) return null;
  if (spec.input === "multi" && values.length === 0) return null;
  const v = String(values[0] ?? "").trim();

  if (col.type === "number") {
    const n = Number(v);
    if (!Number.isFinite(n)) throw badRequest(`"${v}" is not a number for column "${col.name}"`);
    const num = `(JSON_TYPE(${raw}) IN ('INTEGER','UNSIGNED INTEGER','DOUBLE','DECIMAL') AND CAST(${str} AS DECIMAL(38,10)) %s ?)`;
    const ops: Record<string, string> = { equals: "=", not_equals: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
    const sqlOp = ops[node.operator];
    const expr = num.replace("%s", sqlOp);
    if (node.operator === "not_equals") {
      return { sql: `(${isEmpty} OR ${expr})`, params: [n] };
    }
    return { sql: expr, params: [n] };
  }

  if (col.type === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`"${v}" is not a date (YYYY-MM-DD) for "${col.name}"`);
    const ops: Record<string, string> = {
      equals: "=",
      before: "<",
      after: ">",
      on_or_before: "<=",
      on_or_after: ">=",
    };
    return { sql: `(JSON_TYPE(${raw}) = 'STRING' AND ${str} ${ops[node.operator]} ?)`, params: [v] };
  }

  if (col.type === "select") {
    const list = (node.operator === "is_any_of" || node.operator === "is_none_of" ? values : [v]).map((x) =>
      String(x).toLowerCase(),
    );
    const inList = `LOWER(${str}) IN (${list.map(() => "?").join(", ")})`;
    if (node.operator === "equals" || node.operator === "is_any_of") return { sql: inList, params: list };
    return { sql: `(${isEmpty} OR NOT ${inList})`, params: list };
  }

  // text, email, phone
  const lower = `LOWER(${str})`;
  const needle = v.toLowerCase();
  switch (node.operator) {
    case "contains":
      return { sql: `${lower} LIKE ?`, params: [`%${likeEscape(needle)}%`] };
    case "not_contains":
      return { sql: `(${raw} IS NULL OR ${lower} NOT LIKE ?)`, params: [`%${likeEscape(needle)}%`] };
    case "equals":
      return { sql: `${lower} = ?`, params: [needle] };
    case "not_equals":
      return { sql: `(${raw} IS NULL OR ${lower} <> ?)`, params: [needle] };
    case "starts_with":
      return { sql: `${lower} LIKE ?`, params: [`${likeEscape(needle)}%`] };
    case "ends_with":
      return { sql: `${lower} LIKE ?`, params: [`%${likeEscape(needle)}`] };
  }
  throw badRequest(`Unsupported operator "${node.operator}"`);
}

function compileNode(node: FilterNode, columns: Map<string, Column>, depth: number): Sql | null {
  if (node.type === "condition") return compileCondition(node, columns);
  if (depth > MAX_DEPTH) throw badRequest("Filter is nested too deeply");
  const parts = node.children.map((c) => compileNode(c, columns, depth + 1)).filter((x): x is Sql => x !== null);
  if (parts.length === 0) return null;
  const joiner = node.conjunction === "or" ? " OR " : " AND ";
  return { sql: `(${parts.map((x) => x.sql).join(joiner)})`, params: parts.flatMap((x) => x.params) };
}

export function compileFilter(filter: FilterGroup | undefined, columns: Column[]): Sql {
  if (!filter) return { sql: "1=1", params: [] };
  const map = new Map(columns.map((c) => [c.key, c]));
  return compileNode(filter, map, 0) ?? { sql: "1=1", params: [] };
}

export function compileSort(sorts: SortRule[] | undefined, columns: Column[]): Sql {
  const map = new Map(columns.map((c) => [c.key, c]));
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const s of sorts ?? []) {
    const col = map.get(s.columnKey);
    if (!col) throw badRequest(`Unknown column "${s.columnKey}" in sort`);
    const dir = s.direction === "desc" ? "DESC" : "ASC";
    const v = `JSON_UNQUOTE(JSON_EXTRACT(data, ${path(col.key)}))`;
    const expr = col.type === "number" ? `CAST(NULLIF(${v}, 'null') AS DECIMAL(38,10))` : `NULLIF(NULLIF(LOWER(${v}), 'null'), '')`;
    // Empty values always sort last.
    parts.push(`(${expr}) IS NULL ASC`, `${expr} ${dir}`);
  }
  parts.push("id ASC");
  return { sql: parts.join(", "), params };
}
