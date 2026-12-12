"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { IconChevronLeft } from "@/components/icons";
import { RichTextView } from "@/components/RichTextEditor";
import { Button, Card, Chip, ErrorText, PageHeader, ProgressBar, Spinner } from "@/components/ui";
import { RUN_STATUS_TONE } from "@/lib/appearance";
import { api } from "@/lib/client";
import { isHtml } from "@/lib/rich-text";
import { useI18n } from "@/i18n/client";
import type { ActionMessage, ActionRun } from "@/lib/types";

const PAGE = 100;

export function RunScreen() {
  const { runId } = useParams<{ runId: string }>();
  const { t, dt } = useI18n();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ run: ActionRun; messages: ActionMessage[] } | null>(null);
  const [error, setError] = useState("");
  const active = data?.run.status === "queued" || data?.run.status === "running";
  useEffect(() => {
    const load = () =>
      api<{ run: ActionRun; messages: ActionMessage[] }>(`/api/runs/${runId}?page=${page}`).then(setData, (e) => setError(e.message));
    load();
    if (!active) return;
    const timer = setInterval(load, 2000); // still sending in the background
    return () => clearInterval(timer);
  }, [runId, page, active]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;
  const { run, messages } = data;
  const tone = { sent: "green", failed: "red", skipped: "amber" } as const;

  return (
    <div className="space-y-5">
      <PageHeader
        back={
          <Link href="/outbox" className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink">
            <IconChevronLeft size={14} />
            {t("outbox.title")}
          </Link>
        }
        title={run.name || t("run.heading", { channel: t(`channels.${run.channel}`), view: run.viewName ?? t("common.deletedView") })}
        subtitle={[
          run.name && t("run.heading", { channel: t(`channels.${run.channel}`), view: run.viewName ?? t("common.deletedView") }),
          run.databaseName,
          run.templateName && t("outbox.fromTemplate", { name: run.templateName }),
          dt(run.createdAt),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Chip tone={run.provider === "mock" ? "amber" : "gray"}>
              {t("run.provider")}: {run.provider}
            </Chip>
            <Chip tone={RUN_STATUS_TONE[run.status]}>{t(`runStatus.${run.status}`)}</Chip>
          </>
        }
      />
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">
            {t("run.summary", { sent: run.sent, failed: run.failed, skipped: run.skipped, total: run.total })}
            {active ? ` ${t("run.soFar")}` : ""}
          </span>
        </div>
        <ProgressBar value={run.sent + run.failed + run.skipped} total={run.total} tone={run.failed > 0 ? "amber" : "green"} label={t("run.status")} />
      </Card>
      <Card className="overflow-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
          <thead className="text-left text-xs font-semibold text-ink-muted">
            <tr>
              <th className="border-b border-line px-5 py-3.5">{t("run.recipient")}</th>
              <th className="border-b border-line px-3 py-3.5">{t("run.status")}</th>
              {run.channel === "email" && <th className="border-b border-line px-3 py-3.5">{t("run.subject")}</th>}
              <th className="border-b border-line px-3 py-3.5">{t("run.message")}</th>
              <th className="border-b border-line px-5 py-3.5">{t("run.note")}</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.id} className="align-top transition hover:bg-surface-muted/60">
                <td className="whitespace-nowrap border-b border-line/70 px-5 py-3 font-medium">{m.recipient ?? <span className="text-ink-faint">—</span>}</td>
                <td className="border-b border-line/70 px-3 py-3">
                  <Chip tone={tone[m.status]}>{t(`messageStatus.${m.status}`)}</Chip>
                </td>
                {run.channel === "email" && <td className="border-b border-line/70 px-3 py-3">{m.subject}</td>}
                <td className="max-w-md whitespace-pre-wrap border-b border-line/70 px-3 py-3">
                  {run.channel === "email" && isHtml(m.body) ? <RichTextView html={m.body ?? ""} className="whitespace-normal" /> : m.body}
                </td>
                <td className="border-b border-line/70 px-5 py-3 text-xs text-ink-muted">{m.error ?? m.providerMessageId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="flex justify-end gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          {t("common.prev")}
        </Button>
        <Button size="sm" disabled={messages.length < PAGE} onClick={() => setPage(page + 1)}>
          {t("common.next")}
        </Button>
      </div>
    </div>
  );
}
