import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Toaster } from "@/components/Toaster";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "nfilter",
  description: "Databases, filters and saved views that drive email, SMS, WhatsApp and export actions.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/90 backdrop-blur">
          <nav className="mx-auto flex h-12 max-w-[1400px] items-center gap-6 px-6 text-sm">
            <Link href="/" className="font-semibold tracking-tight text-neutral-900">
              nfilter
            </Link>
            <Link href="/" className="text-neutral-600 hover:text-neutral-900">
              Databases
            </Link>
            <Link href="/outbox" className="text-neutral-600 hover:text-neutral-900">
              Outbox
            </Link>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-6">{children}</main>
        <Toaster />
      </body>
    </html>
  );
}
