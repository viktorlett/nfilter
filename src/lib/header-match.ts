// Matches CSV headers to database columns, forgiving cosmetic differences. Pure: no server-only imports.
import type { Column } from "./types";

/**
 * The comparable form of a header or column name: no BOM, accents or letter case, and every run of
 * spaces, underscores, hyphens or punctuation turned into one space.
 * "  Họ_và-TÊN " -> "ho va ten", "Full Name" / "full_name" / "FULL-NAME" -> "full name".
 */
export function normalizeHeader(value: string): string {
  return value
    .replace(/^﻿/, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // combining accents
    .replace(/[đĐ]/g, "d") // Vietnamese đ has no decomposition
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Which CSV header each database column was matched to (null when the file has none for it). */
export interface ColumnMatch {
  key: string;
  name: string;
  header: string | null;
}

export interface HeaderMatchResult {
  /** For each header position, the column its values go into, or null if the header is ignored. */
  byPosition: (Column | null)[];
  /** One entry per database column, in the database's order. */
  columns: ColumnMatch[];
  /** Non-blank headers that match no column; their values are not imported. */
  ignored: string[];
  /** Problems that stop the import: ambiguous or repeated headers, missing required columns. */
  issues: { column: string; message: string }[];
}

const compact = (value: string) => normalizeHeader(value).replace(/ /g, "");

// Tried in order for each header; the first tier with any candidate decides.
const TIERS: ((header: string, c: Column) => boolean)[] = [
  (h, c) => h.trim() === c.name.trim(), // exact name
  (h, c) => h.trim() === c.key, // exact key
  (h, c) => {
    const n = normalizeHeader(h);
    return n !== "" && (n === normalizeHeader(c.name) || n === normalizeHeader(c.key));
  },
  (h, c) => {
    // Last resort: separators dropped entirely, so "E-mail" / "Email" and "FullName" / "Full name" meet.
    const n = compact(h);
    return n !== "" && (n === compact(c.name) || n === compact(c.key));
  },
];

/**
 * Matches each header to a column by name, then key, then normalized name or key, then the same without
 * separators, in any order.
 * Never guesses: a header that fits several columns equally well, or two headers that fit the same
 * column, are reported as issues. Missing required columns are issues; missing optional ones are fine.
 */
export function matchHeaders(headers: string[], columns: Column[]): HeaderMatchResult {
  const issues: HeaderMatchResult["issues"] = [];
  const ignored: string[] = [];
  const byPosition: (Column | null)[] = [];
  const claimedBy = new Map<string, string[]>(); // column key -> headers that matched it

  headers.forEach((header, i) => {
    let candidates: Column[] = [];
    for (const fits of TIERS) {
      candidates = columns.filter((c) => fits(header, c));
      if (candidates.length) break;
    }
    if (candidates.length === 1) {
      const col = candidates[0];
      claimedBy.set(col.key, [...(claimedBy.get(col.key) ?? []), header]);
      byPosition.push(col);
      return;
    }
    byPosition.push(null);
    if (candidates.length > 1) {
      issues.push({
        column: header,
        message: `Header "${header}" (column ${i + 1}) could be any of: ${candidates.map((c) => `"${c.name}"`).join(", ")}. Rename it to match one exactly`,
      });
    } else if (header.trim()) {
      ignored.push(header);
    }
  });

  for (const [key, matched] of claimedBy) {
    if (matched.length < 2) continue;
    const col = columns.find((c) => c.key === key)!;
    issues.push({ column: col.name, message: `Headers ${matched.map((h) => `"${h}"`).join(", ")} all match column "${col.name}". Keep only one` });
    // Don't import either: which one is meant is unknown.
    byPosition.forEach((c, i) => {
      if (c?.key === key) byPosition[i] = null;
    });
  }

  const missing = columns.filter((c) => c.required && !claimedBy.has(c.key));
  if (missing.length) {
    issues.push({
      column: missing.map((c) => c.name).join(", "),
      message: `Required column${missing.length > 1 ? "s" : ""} missing from the file: ${missing.map((c) => `"${c.name}"`).join(", ")}`,
    });
  }

  const columnsOut = columns.map((c) => {
    const pos = byPosition.findIndex((m) => m?.key === c.key);
    return { key: c.key, name: c.name, header: pos >= 0 ? headers[pos] : null };
  });
  return { byPosition, columns: columnsOut, ignored, issues };
}
