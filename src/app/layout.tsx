import type { Metadata } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { Toaster } from "@/components/Toaster";
import { I18nProvider } from "@/i18n/client";
import { getLocale } from "@/i18n/server";
import "./globals.css";

// Plus Jakarta Sans has a Vietnamese subset, so accented text renders in the same face.
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin", "latin-ext", "vietnamese"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "nFilter", template: "%s · nFilter" },
  description: "Databases, filters and saved views that drive email, SMS, WhatsApp and export actions.",
};

async function LocaleRoot({ children }: { children: React.ReactNode }) {
  return <I18nProvider locale={await getLocale()}>{children}</I18nProvider>;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jakarta.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        {/* The language comes from a cookie, which is request data: it is read inside this boundary so the
            rest of the page can still be prerendered (cacheComponents). */}
        <Suspense fallback={null}>
          <LocaleRoot>
            <AppShell>{children}</AppShell>
            <Toaster />
          </LocaleRoot>
        </Suspense>
      </body>
    </html>
  );
}
