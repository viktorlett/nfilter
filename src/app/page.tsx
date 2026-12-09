"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconDatabase, IconPlus } from "@/components/icons";
import { Button, Card, Chip, ErrorText, PageHeader, Spinner } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { toneFor } from "@/lib/appearance";
import { api } from "@/lib/client";
import type { DatabaseSummary } from "@/lib/types";

const ICON_TONES = {
  amber: "bg-amber-100 text-amber-700",
  blue: "bg-sky-100 text-sky-700",
  green: "bg-emerald-100 text-emerald-700",
  purple: "bg-violet-100 text-violet-700",
  pink: "bg-pink-100 text-pink-700",
  teal: "bg-teal-100 text-teal-700",
  orange: "bg-orange-100 text-orange-700",
  gray: "bg-stone-100 text-stone-700",
} as const;

export default function HomePage() {
  const [dbs, setDbs] = useState<DatabaseSummary[] | null>(null);
  const [error, setError] = useState("");
  const { t, dt } = useI18n();

  useEffect(() => {
    api<DatabaseSummary[]>("/api/databases").then(setDbs, (e) => setError(e.message));
  }, []);

  const newButton = (label: string) => (
    <Link href="/databases/new" tabIndex={-1}>
      <Button variant="primary">
        <IconPlus size={16} />
        {label}
      </Button>
    </Link>
  );

  return (
    <div>
      <PageHeader title={t("home.title")} subtitle={t("home.subtitle")} actions={newButton(t("shell.newDatabase"))} />
      <ErrorText>{error}</ErrorText>
      {!dbs && !error && <Spinner />}
      {dbs && dbs.length === 0 && (
        <Card className="flex flex-col items-center px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <IconDatabase size={26} />
          </span>
          <p className="mb-5 text-ink-muted">{t("home.empty")}</p>
          {newButton(t("home.createFirst"))}
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {dbs?.map((db) => (
          <Link
            key={db.id}
            href={`/databases/${db.id}`}
            className="group flex flex-col rounded-card bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${ICON_TONES[toneFor(db.name)]}`}>
                <IconDatabase size={20} />
              </span>
              <Chip tone="gray">{t("counts.views", { count: db.viewCount })}</Chip>
            </div>
            <h2 className="truncate text-lg font-bold tracking-tight">{db.name}</h2>
            <p className="mt-1 line-clamp-2 min-h-10 text-sm text-ink-muted">{db.description}</p>
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-ink-muted">
              <span className="font-semibold text-ink">{t("counts.rows", { count: db.recordCount })}</span>
              <span>{dt(db.createdAt)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
