"use client";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, type Locale } from "./config";
import { en } from "./messages/en";
import { vi } from "./messages/vi";
import { formatCompact, formatDateTime, formatNumber, translate, type MessageKey, type Messages, type Vars } from "./translate";

// Both catalogs are small, so they ship together and switching language needs no extra request.
const CATALOGS: Record<Locale, Messages> = { en, vi };

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

/** Provides the request's locale (read from the cookie on the server, see src/app/layout.tsx). */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  useEffect(() => {
    // The static shell can't know the cookie, so <html lang> starts as "en" and is corrected here.
    document.documentElement.lang = locale;
  }, [locale]);
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export interface I18n {
  locale: Locale;
  /** Translated text for a key; {name} placeholders come from vars, plurals from vars.count. */
  t: (key: MessageKey, vars?: Vars) => string;
  /** A number formatted for the locale (1234.5 -> "1,234.5" / "1.234,5"). */
  n: (value: number) => string;
  /** A short number for tight spaces (12480 -> "12.5K"). */
  nc: (value: number) => string;
  /** A timestamp from the API formatted as date and time for the locale. */
  dt: (value: string) => string;
}

export function useI18n(): I18n {
  const locale = useContext(LocaleContext);
  return useMemo(
    () => ({
      locale,
      t: (key, vars) => translate(CATALOGS[locale], locale, key, vars),
      n: (value) => formatNumber(locale, value),
      nc: (value) => formatCompact(locale, value),
      dt: (value) => formatDateTime(locale, value),
    }),
    [locale],
  );
}

/** Remembers the chosen language for a year. The caller refreshes the page to re-render in it. */
export function saveLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
