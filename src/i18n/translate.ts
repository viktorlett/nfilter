// Message lookup, interpolation, plurals and Intl formatting. Pure functions, used on both sides.
import type { Locale } from "./config";
import { en } from "./messages/en";

type Plural = { readonly one: string; readonly other: string };

/** The shape every catalog must have: the same keys as en, with any text. */
export type Catalog<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? { readonly one: string; readonly other: string } : Catalog<T[K]>;
};
export type Messages = Catalog<typeof en>;

type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : T[K] extends Plural ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every valid key, such as "home.title" or "counts.rows". */
export type MessageKey = Paths<typeof en>;
export type Vars = Record<string, string | number>;

const numberFormats = new Map<Locale, Intl.NumberFormat>();
export function formatNumber(locale: Locale, n: number): string {
  let f = numberFormats.get(locale);
  if (!f) numberFormats.set(locale, (f = new Intl.NumberFormat(locale)));
  return f.format(n);
}

const compactFormats = new Map<Locale, Intl.NumberFormat>();
/** A short number for tight spaces: 12480 -> "12.5K" (en). */
export function formatCompact(locale: Locale, n: number): string {
  let f = compactFormats.get(locale);
  if (!f) compactFormats.set(locale, (f = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 })));
  return f.format(n);
}

/**
 * Formats a timestamp from the API ("2026-12-08 21:05:00", as MySQL returns it) or an ISO string as a
 * date and time in the locale's style. Anything unparseable is returned unchanged.
 */
export function formatDateTime(locale: Locale, value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) : new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
}

function lookup(messages: Messages, key: string): string | Plural | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === "string") return node;
  if (node && typeof node === "object" && "other" in node) return node as Plural;
  return undefined;
}

/** Replaces {name} with vars.name (numbers formatted for the locale). {{name}} template tokens are left alone. */
export function interpolate(locale: Locale, text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (whole, name: string) => {
    const v = vars[name];
    if (v === undefined) return whole;
    return typeof v === "number" ? formatNumber(locale, v) : v;
  });
}

/**
 * The text for `key` in `messages`. Plural messages pick their form from vars.count with the locale's
 * plural rules. An unknown key returns the key itself, so a gap is visible instead of blank.
 */
export function translate(messages: Messages, locale: Locale, key: MessageKey, vars?: Vars): string {
  const msg = lookup(messages, key);
  if (msg === undefined) return key;
  if (typeof msg === "string") return interpolate(locale, msg, vars);
  const count = Number(vars?.count ?? 0);
  const form = new Intl.PluralRules(locale).select(count);
  return interpolate(locale, form === "one" ? msg.one : msg.other, vars);
}
