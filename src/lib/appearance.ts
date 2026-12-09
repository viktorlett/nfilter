// Small pure helpers for the look of things: avatars, progress and colour tones. Used by the UI, unit tested.
import type { ColumnType } from "./types";

/** Pastel tones shared by chips, avatars and column markers. Each maps to Tailwind classes in components/ui.tsx. */
export const TONES = ["gray", "amber", "blue", "green", "purple", "pink", "teal", "orange"] as const;
export type Tone = (typeof TONES)[number];

/** Up to two letters for an avatar: "Lan Pham" -> "LP", "an.nguyen@x.co" -> "AN", "Đức" -> "Đ". */
export function initials(nameOrEmail: string): string {
  const base = nameOrEmail.includes("@") ? nameOrEmail.split("@")[0] : nameOrEmail;
  const words = base.split(/[\s._\-]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => Array.from(w)[0]);
  return letters.join("").toLocaleUpperCase() || "?";
}

/** The same text always gets the same tone, so a person's avatar or a select option keeps its colour. */
export function toneFor(seed: string, tones: readonly Tone[] = TONES.slice(1)): Tone {
  let h = 0;
  for (const ch of seed) h = (Math.imul(h, 31) + ch.codePointAt(0)!) | 0;
  return tones[Math.abs(h) % tones.length];
}

/** Whole-number percentage of part in total, between 0 and 100. 0 when there is no total. */
export function percent(part: number, total: number): number {
  if (!(total > 0) || !(part > 0)) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

/** The coloured dot in a column header says what kind of data the column holds. */
export const COLUMN_TYPE_TONE: Record<ColumnType, Tone> = {
  text: "gray",
  number: "blue",
  email: "purple",
  phone: "teal",
  date: "amber",
  boolean: "green",
  select: "pink",
};

export const RUN_STATUS_TONE: Record<"draft" | "queued" | "running" | "completed" | "failed", Tone | "red"> = {
  draft: "purple",
  queued: "gray",
  running: "blue",
  completed: "green",
  failed: "red",
};

export const CHANNEL_TONE: Record<"email" | "sms" | "whatsapp", Tone> = { email: "purple", sms: "blue", whatsapp: "green" };
