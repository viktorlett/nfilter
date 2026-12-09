"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IconSend } from "@/components/icons";
import { Button, Card, Chip, ErrorText, Input, PageHeader, PillTab, PillTabs, ProgressBar, Spinner, StatusDot } from "@/components/ui";
import { toast } from "@/components/Toaster";
import { CHANNEL_TONE, RUN_STATUS_TONE } from "@/lib/appearance";
import { api } from "@/lib/client";
import { useI18n } from "@/i18n/client";
import type { ActionRun } from "@/lib/types";

export default function OutboxPage() {
  const [runs, setRuns] = useState<ActionRun[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"sent" | "saved">("sent");
  const [drafts, setDrafts] = useState<ActionRun[] | null>(null);
  const { t, dt } = useI18n();
  const match = (r: ActionRun) => !q.trim() || `${r.name} ${r.templateName ?? ""}`.toLowerCase().includes(q.trim().toLowerCase());
  const shown = runs?.filter(match);
  const load = useCallback(() => {
    api<ActionRun[]>("/api/runs").then(setRuns, (e) => setError(e.message));
    api<ActionRun[]>("/api/runs?status=draft").then(setDrafts, (e) => setError(e.message));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title={t("outbox.title")}
        subtitle={t("outbox.subtitle")}
        actions={((runs?.length ?? 0) > 0 || (drafts?.length ?? 0) > 0) && <Input className="w-64" type="search" aria-label={t("outbox.search")} placeholder={t("outbox.search")} value={q} onChange={(e) => setQ(e.target.value)} />}
      />
      <ErrorText>{error}</ErrorText>
      <PillTabs label={t("outbox.title")} className="mb-4 w-fit">
        <PillTab active={tab === "sent"} onClick={() => setTab("sent")}>
          {t("outbox.sentTab")}
        </PillTab>
        <PillTab active={tab === "saved"} onClick={() => setTab("saved")}>
          {t("outbox.savedTab")}
          {drafts && drafts.length > 0 && <span className="ml-1.5 tabular-nums opacity-70">{drafts.length}</span>}
        </PillTab>
      </PillTabs>
      {tab === "saved" && <SavedActions drafts={drafts?.filter(match) ?? null} onChanged={load} />}
      {tab === "sent" && !runs && !error && <Spinner />}
      {tab === "sent" && runs && runs.length === 0 && (
        <Card className="flex flex-col items-center px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <IconSend size={24} />
          </span>
          <p className="text-ink-muted">{t("outbox.empty")}</p>
        </Card>
      )}
      {tab === "sent" && runs && runs.length > 0 && (
        <Card className="overflow-auto">
          <table className="w-full min-w-[820px] border-separate border-spacing-0 text-sm">
            <thead className="text-left text-xs font-semibold text-ink-muted">
              <tr>
                <th className="border-b border-line px-5 py-3.5">{t("outbox.action")}</th>
                <th className="border-b border-line px-3 py-3.5">{t("outbox.when")}</th>
                <th className="border-b border-line px-3 py-3.5">{t("outbox.channel")}</th>
                <th className="border-b border-line px-3 py-3.5">{t("outbox.databaseView")}</th>
                <th className="border-b border-line px-3 py-3.5">{t("outbox.provider")}</th>
                <th className="w-56 border-b border-line px-3 py-3.5">{t("outbox.result")}</th>
                <th className="border-b border-line px-5 py-3.5">
                  <span className="sr-only">{t("outbox.details")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown?.map((r) => (
                <tr key={r.id} className="transition hover:bg-surface-muted/60">
                  <td className="border-b border-line/70 px-5 py-3.5">
                    <div className="font-semibold">{r.name || t("run.heading", { channel: t(`channels.${r.channel}`), view: r.viewName ?? t("common.deletedView") })}</div>
                    {r.templateName && <div className="text-xs text-ink-muted">{t("outbox.fromTemplate", { name: r.templateName })}</div>}
                  </td>
                  <td className="whitespace-nowrap border-b border-line/70 px-3 py-3.5 text-ink-muted">{dt(r.createdAt)}</td>
                  <td className="border-b border-line/70 px-3 py-3.5">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <StatusDot tone={CHANNEL_TONE[r.channel]} />
                      {t(`channels.${r.channel}`)}
                    </span>
                  </td>
                  <td className="border-b border-line/70 px-3 py-3.5">
                    <div className="font-semibold">{r.databaseName}</div>
                    <div className="text-xs text-ink-muted">{r.viewName ?? <span className="text-ink-faint">{t("common.deletedView")}</span>}</div>
                  </td>
                  <td className="border-b border-line/70 px-3 py-3.5">
                    <Chip tone={r.provider === "mock" ? "amber" : "gray"}>{r.provider}</Chip>
                  </td>
                  <td className="border-b border-line/70 px-3 py-3.5">
                    <ProgressBar value={r.sent} total={r.total} tone={r.failed > 0 ? "amber" : "green"} label={t("outbox.result")} />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <Chip tone="green">{t("counts.sent", { count: r.sent })}</Chip>
                      {r.failed > 0 && <Chip tone="red">{t("counts.failed", { count: r.failed })}</Chip>}
                      {r.skipped > 0 && <Chip tone="amber">{t("counts.skipped", { count: r.skipped })}</Chip>}
                      {r.status !== "completed" && <Chip tone={RUN_STATUS_TONE[r.status]}>{t(`runStatus.${r.status}`)}</Chip>}
                    </div>
                  </td>
                  <td className="border-b border-line/70 px-5 py-3.5 text-right">
                    <Link href={`/outbox/${r.id}`} className="inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold text-ink ring-1 ring-line hover:bg-surface-muted">
                      {t("outbox.details")}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

/** Actions saved with Save: open to edit, send now, duplicate or delete. */
function SavedActions({ drafts, onChanged }: { drafts: ActionRun[] | null; onChanged: () => void }) {
  const { t, dt } = useI18n();
  const [confirm, setConfirm] = useState<{ id: number; kind: "send" | "delete" } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  async function act(d: ActionRun, kind: "send" | "delete" | "duplicate") {
    setBusy(d.id);
    try {
      if (kind === "send") {
        const run = await api<ActionRun>(`/api/runs/${d.id}/send`, { method: "POST" });
        toast(t("outbox.sentNow", { name: run.name }), "success");
      } else if (kind === "delete") {
        await api(`/api/runs/${d.id}`, { method: "DELETE" });
        toast(t("outbox.deletedDraft", { name: d.name }), "success");
      } else {
        const name = t("templates.copyName", { name: d.name }).slice(0, 191);
        const { channel, recipientKey, subject, body, dedupe } = d.config;
        await api(`/api/views/${d.viewId}/actions?save=1`, { method: "POST", json: { name, templateId: d.templateId, channel, recipientKey, subject, body, dedupe } });
        toast(t("actions.savedDraft", { name }), "success");
      }
      setConfirm(null);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (!drafts) return <Spinner />;
  if (drafts.length === 0) {
    return (
      <Card className="px-6 py-16 text-center">
        <p className="text-ink-muted">{t("outbox.noDrafts")}</p>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-muted">{t("outbox.draftsHelp")}</p>
      {drafts.map((d) => (
        <Card key={d.id} className="flex flex-wrap items-center gap-4 p-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{d.name}</span>
              <Chip tone={RUN_STATUS_TONE.draft}>{t("runStatus.draft")}</Chip>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <StatusDot tone={CHANNEL_TONE[d.channel]} />
                {t(`channels.${d.channel}`)}
              </span>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              {d.databaseName} · {d.viewName ?? t("common.deletedView")}
              {d.templateName && ` · ${t("outbox.fromTemplate", { name: d.templateName })}`} · {t("outbox.savedAt", { when: dt(d.createdAt) })}
            </p>
            {d.config.subject && <p className="mt-1 truncate text-sm">{d.config.subject}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {d.viewId && (
              <Link
                href={`/databases/${d.databaseId}?view=${d.viewId}&action=${d.id}`}
                className="inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold text-ink ring-1 ring-line hover:bg-surface-muted"
              >
                {t("outbox.openDraft")}
              </Link>
            )}
            {confirm?.id === d.id ? (
              <>
                <Button size="sm" variant={confirm.kind === "send" ? "primary" : "danger"} disabled={busy === d.id} onClick={() => act(d, confirm.kind)}>
                  {confirm.kind === "send" ? t("outbox.confirmSend") : t("outbox.confirmDelete")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                  {t("common.cancel")}
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="primary" disabled={!d.viewId} onClick={() => setConfirm({ id: d.id, kind: "send" })}>
                  {t("outbox.sendNow")}
                </Button>
                <Button size="sm" variant="ghost" disabled={!d.viewId || busy === d.id} onClick={() => act(d, "duplicate")}>
                  {t("templates.duplicate")}
                </Button>
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirm({ id: d.id, kind: "delete" })}>
                  {t("common.delete")}
                </Button>
              </>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
