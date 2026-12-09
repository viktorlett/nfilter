// Parsing and validation of cell values against a column definition.
// Shared by CSV import, row create/edit and the browser (for inline errors).
import type { CellValue, Column } from "./types";

export type ParseResult = { ok: true; value: CellValue } | { ok: false; error: string };

/** Keeps numbers inside the index's DECIMAL(30,10). */
export const MAX_NUMBER = 1e15;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{6,15}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NUMBER_RE = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const TRUE_WORDS = new Set(["true", "yes", "y", "1", "x", "checked"]);
const FALSE_WORDS = new Set(["false", "no", "n", "0", "unchecked"]);

export function isEmptyInput(raw: unknown): boolean {
  return raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "");
}

/** Parses a raw input (CSV string, form value, JSON) into the stored value for a column. */
export function parseValue(column: Pick<Column, "type" | "required" | "options">, raw: unknown): ParseResult {
  if (column.type === "boolean" && typeof raw === "boolean") return { ok: true, value: raw };
  if (isEmptyInput(raw)) {
    if (column.type === "boolean") return { ok: true, value: false };
    return column.required ? { ok: false, error: "is required" } : { ok: true, value: null };
  }
  const s = String(raw).trim();

  switch (column.type) {
    case "text":
      return { ok: true, value: s };
    case "number": {
      let n: number;
      if (typeof raw === "number" && Number.isFinite(raw)) n = raw;
      else if (NUMBER_RE.test(s)) n = Number(s);
      else return { ok: false, error: `"${s}" is not a number` };
      if (Math.abs(n) >= MAX_NUMBER) return { ok: false, error: `"${s}" is too large (limit is ±${MAX_NUMBER.toExponential(0)})` };
      return { ok: true, value: n };
    }
    case "email":
      if (!EMAIL_RE.test(s)) return { ok: false, error: `"${s}" is not a valid email` };
      return { ok: true, value: s.toLowerCase() };
    case "phone": {
      const normalized = s.replace(/[\s\-().]/g, "");
      if (!PHONE_RE.test(normalized)) return { ok: false, error: `"${s}" is not a valid phone number` };
      return { ok: true, value: normalized };
    }
    case "date": {
      const m = DATE_RE.exec(s);
      if (!m) return { ok: false, error: `"${s}" is not a date in YYYY-MM-DD format` };
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
        return { ok: false, error: `"${s}" is not a real date` };
      }
      return { ok: true, value: s };
    }
    case "boolean": {
      const w = s.toLowerCase();
      if (TRUE_WORDS.has(w)) return { ok: true, value: true };
      if (FALSE_WORDS.has(w)) return { ok: true, value: false };
      return { ok: false, error: `"${s}" is not true/false` };
    }
    case "select": {
      const match = column.options.find((o) => o.toLowerCase() === s.toLowerCase());
      if (!match) return { ok: false, error: `"${s}" is not one of: ${column.options.join(", ")}` };
      return { ok: true, value: match };
    }
  }
}

/** Formats a stored value for display or CSV export. */
export function formatValue(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

/** Builds a column key (used in JSON storage and templates) from a display name. */
export function slugifyKey(name: string): string {
  let key = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  if (!key) key = "column";
  if (/^\d/.test(key)) key = `c_${key}`;
  return key;
}

export const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
