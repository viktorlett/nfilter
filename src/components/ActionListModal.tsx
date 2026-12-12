"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Chip, ErrorText, Input, Modal, PillTab, PillTabs, Spinner, StatusDot } from "./ui";
import { toast } from "./Toaster";
import { useI18n } from "@/i18n/client";
import { filterActions, mergeActions, stepIndex, type ActionListFilter } from "@/lib/action-list";
import { CHANNEL_TONE, RUN_STATUS_TONE } from "@/lib/appearance";
import { api } from "@/lib/client";
import { formLinkValues, formsForRun } from "@/lib/forms";
import { isHtml, renderHtmlTemplate } from "@/lib/rich-text";
import { renderTemplate } from "@/lib/template";
import { RichTextView } from "./RichTextEditor";
import type { ActionMessage, ActionRun, Column, DataRecord, View } from "@/lib/types";

type Props = {
  open: boolean;
  onClose: () => void;
  view: View;
  columns: Column[];
  /** Rows the view matches now: who a saved action would go to. */
  total: number;
  totalCapped?: boolean;
  sample?: DataRecord;
  /** Opens a saved action in the Actions dialog. */
  onEdit: (draft: ActionRun) => void;
  /** The earlier steps of the view, first to last, shown in the title: "Leads › Replied › Booked". */
  path?: string[];
};

/** The view's actions, saved and sent, to review one by one. */
export function ActionListModal(props: Props) {
  return props.open ? <ActionList {...props} /> : null;
}

function ActionList({ open, onClose, view, columns, total, totalCapped, sample, onEdit, path }: Props) {
  const { t } = useI18n();
  const [all, setAll] = useState<ActionRun[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<ActionListFilter>("all");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([api<ActionRun[]>(`/api/views/${view.id}/actions?status=draft`), api<ActionRun[]>(`/api/views/${view.id}/actions`)]).then(
        ([drafts, sent]) => setAll(mergeActions(drafts, sent)),
        (e) => setError((e as Error).message),
      ),
    [view.id],
  );
  useEffect(() => {
    load();
  }, [load]);

  const list = useMemo(() => filterActions(all ?? [], filter, q), [all, filter, q]);
  const index = list.findIndex((r) => r.id === selectedId);
  const selected = index >= 0 ? list[index] : null;
  const step = useCallback(
    (delta: number) => {
      const next = stepIndex(index < 0 ? 0 : index, index < 0 ? 0 : delta, list.length);
      if (next >= 0) setSelectedId(list[next].id);
    },
    [index, list],
  );

  // ← / → step through the list, unless the user is typing in the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  return (
    <Modal open={open} onClose={onClose} title={t("actionList.title", { view: [...(path ?? []), view.name].join(" › ") })} xl>
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <PillTabs label={t("actionList.filter")}>
              {(["all", "saved", "sent"] as const).map((f) => (
                <PillTab key={f} active={filter === f} onClick={() => setFilter(f)}>
                  {t(`actionList.filters.${f}`)}
                </PillTab>
              ))}
            </PillTabs>
            <Input className="h-9 min-w-0 flex-1" type="search" aria-label={t("outbox.search")} placeholder={t("outbox.search")} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!all && !error && <Spinner />}
          {all && list.length === 0 && <p className="rounded-2xl bg-surface-muted px-4 py-8 text-center text-sm text-ink-muted">{t("actionList.empty")}</p>}
          <ul className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-1" aria-label={t("actionList.title", { view: view.name })}>
            {list.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === selectedId ? "true" : undefined}
                  onClick={() => setSelectedId(r.id)}
                  className={
                    "w-full rounded-xl px-3 py-2.5 text-left transition " +
                    (r.id === selectedId ? "bg-accent-soft ring-1 ring-accent/30" : "hover:bg-surface-muted")
                  }
                >
                  <span className="flex items-center gap-2">
                    <StatusDot tone={CHANNEL_TONE[r.channel]} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.name || t("run.heading", { channel: t(`channels.${r.channel}`), view: view.name })}</span>
                    <Chip tone={RUN_STATUS_TONE[r.status]}>{t(`runStatus.${r.status}`)}</Chip>
                  </span>
                  <ActionMeta run={r} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 rounded-2xl border border-line p-4">
          {selected ? (
            <ActionDetail
              key={selected.id}
              run={selected}
              position={{ index, count: list.length }}
              onStep={step}
              view={view}
              columns={columns}
              total={total}
              totalCapped={totalCapped}
              sample={sample}
              onEdit={onEdit}
              onChanged={(nextId) => {
                if (nextId !== undefined) setSelectedId(nextId);
                load();
              }}
            />
          ) : (
            <p className="py-16 text-center text-sm text-ink-muted">{list.length ? t("actionList.pick") : t("actionList.nothingToShow")}</p>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ActionMeta({ run }: { run: ActionRun }) {
  const { t, dt } = useI18n();
  return (
    <span className="mt-0.5 block truncate pl-4 text-xs text-ink-muted">
      {t(`channels.${run.channel}`)} · {dt(run.createdAt)}
      {run.templateName && ` · ${t("outbox.fromTemplate", { name: run.templateName })}`}
      {run.status !== "draft" && ` · ${t("counts.sent", { count: run.sent })}`}
    </span>
  );
}

function ActionDetail({
  run,
  position,
  onStep,
  view,
  columns,
  total,
  totalCapped,
  sample,
  onEdit,
  onChanged,
}: {
  run: ActionRun;
  position: { index: number; count: number };
  onStep: (delta: number) => void;
  view: View;
  columns: Column[];
  total: number;
  totalCapped?: boolean;
  sample?: DataRecord;
  onEdit: (draft: ActionRun) => void;
  onChanged: (selectId?: string | null) => void;
}) {
  const { t, n } = useI18n();
  const draft = run.status === "draft";
  const [messages, setMessages] = useState<ActionMessage[] | null>(null);
  const [confirm, setConfirm] = useState<"send" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const recipientName = columns.find((c) => c.key === run.config.recipientKey)?.name ?? run.config.recipientKey;

  useEffect(() => {
    if (draft) return;
    api<{ messages: ActionMessage[] }>(`/api/runs/${run.id}`).then(
      (res) => setMessages(res.messages),
      () => setMessages([]),
    );
  }, [run.id, draft]);

  // A saved action is shown as the first row would get it now; a sent one as it was actually sent.
  const preview = useMemo(() => {
    if (!draft || !sample) return null;
    // Drafts keep no form snapshot; the view's form is what {{form_link}} would open now.
    const values = { ...sample.data, ...formLinkValues(run.config.forms ?? formsForRun(view.forms, null), sample.data) };
    return { subject: renderTemplate(run.config.subject ?? "", values), body: run.channel === "email" && isHtml(run.config.body) ? renderHtmlTemplate(run.config.body, values) : renderTemplate(run.config.body, values) };
  }, [draft, sample, run, view.forms]);

  async function act(kind: "send" | "delete" | "duplicate") {
    setBusy(true);
    try {
      if (kind === "send") {
        const sent = await api<ActionRun>(`/api/runs/${run.id}/send`, { method: "POST" });
        toast(t("outbox.sentNow", { name: sent.name }), "success");
        onChanged();
      } else if (kind === "delete") {
        await api(`/api/runs/${run.id}`, { method: "DELETE" });
        toast(t("outbox.deletedDraft", { name: run.name }), "success");
        onChanged(null);
      } else {
        const name = t("templates.copyName", { name: run.name || t(`channels.${run.channel}`) }).slice(0, 191);
        const { channel, recipientKey, subject, body, dedupe } = run.config;
        const copy = await api<ActionRun>(`/api/views/${view.id}/actions?save=1`, {
          method: "POST",
          json: { name, templateId: run.templateId, channel, recipientKey, subject, body, dedupe },
        });
        toast(t("actions.savedDraft", { name }), "success");
        onChanged(copy.id);
      }
      setConfirm(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" aria-label={t("actionList.prev")} disabled={position.index <= 0} onClick={() => onStep(-1)}>
          {t("common.prev")}
        </Button>
        <span className="flex-1 text-center text-xs text-ink-muted tabular-nums">{t("actionList.position", { index: position.index + 1, count: position.count })}</span>
        <Button size="sm" variant="ghost" aria-label={t("actionList.next")} disabled={position.index >= position.count - 1} onClick={() => onStep(1)}>
          {t("common.next")}
        </Button>
      </div>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-bold">{run.name || t("run.heading", { channel: t(`channels.${run.channel}`), view: view.name })}</h3>
          <Chip tone={RUN_STATUS_TONE[run.status]}>{t(`runStatus.${run.status}`)}</Chip>
        </div>
        <ActionMeta run={run} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        <dt className="text-ink-muted">{t("actionList.channel")}</dt>
        <dd className="font-semibold">{t(`channels.${run.channel}`)}</dd>
        <dt className="text-ink-muted">{t("actions.sendTo")}</dt>
        <dd className="font-semibold">{recipientName}</dd>
        <dt className="text-ink-muted">{t("actionList.template")}</dt>
        <dd className="font-semibold">{run.templateName ?? t("actionList.noTemplate")}</dd>
        {draft ? (
          <>
            <dt className="text-ink-muted">{t("actionList.recipientsNow")}</dt>
            <dd className="font-semibold">
              {t("counts.rows", { count: total })}
              {totalCapped ? "+" : ""}
            </dd>
          </>
        ) : (
          <>
            <dt className="text-ink-muted">{t("outbox.result")}</dt>
            <dd className="flex flex-wrap gap-1">
              <Chip tone="green">{t("counts.sent", { count: run.sent })}</Chip>
              {run.failed > 0 && <Chip tone="red">{t("counts.failed", { count: run.failed })}</Chip>}
              {run.skipped > 0 && <Chip tone="amber">{t("counts.skipped", { count: run.skipped })}</Chip>}
            </dd>
          </>
        )}
        {run.config.forms?.[0] && (
          <>
            <dt className="text-ink-muted">{t("actionList.formLink")}</dt>
            <dd className="truncate font-mono text-[11px]">{run.config.forms[0].formUrl}</dd>
          </>
        )}
      </dl>
      <div className="rounded-2xl bg-surface-muted p-3">
        <p className="mb-1 text-xs font-medium text-ink-muted">
          {draft && preview && sample
            ? t("actions.previewFor", { recipient: String(sample.data[run.config.recipientKey] ?? t("actions.noRecipient")) })
            : t("actionList.message")}
        </p>
        {run.channel === "email" && <p className="font-medium">{preview?.subject ?? run.config.subject}</p>}
        {run.channel === "email" && isHtml(run.config.body) ? (
          <RichTextView html={preview?.body ?? run.config.body} />
        ) : (
          <p className="whitespace-pre-wrap break-words">{preview?.body ?? run.config.body}</p>
        )}
      </div>
      {draft && <p className="text-xs text-ink-muted">{t("outbox.draftsHelp")}</p>}
      {!draft && (
        <div>
          {!messages && <Spinner />}
          {messages && messages.length > 0 && (
            <table className="w-full text-xs">
              <thead className="text-left text-ink-muted">
                <tr>
                  <th className="py-1 pr-2 font-semibold">{t("run.recipient")}</th>
                  <th className="py-1 pr-2 font-semibold">{t("run.status")}</th>
                  <th className="py-1 font-semibold">{t("actionList.error")}</th>
                </tr>
              </thead>
              <tbody>
                {messages.slice(0, 8).map((m) => (
                  <tr key={m.id} className="border-t border-line/70">
                    <td className="max-w-40 truncate py-1 pr-2">{m.recipient ?? "—"}</td>
                    <td className="py-1 pr-2">{t(`messageStatus.${m.status}`)}</td>
                    <td className="truncate py-1 text-rose-700">{m.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {messages && messages.length > 8 && <p className="mt-1 text-xs text-ink-faint">{t("actionList.more", { count: n(run.total - 8) })}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        {draft ? (
          confirm ? (
            <>
              <Button size="sm" variant={confirm === "send" ? "primary" : "danger"} disabled={busy} onClick={() => act(confirm)}>
                {confirm === "send" ? t("outbox.confirmSend") : t("outbox.confirmDelete")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => onEdit(run)}>
                {t("common.edit")}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setConfirm("send")}>
                {t("outbox.sendNow")}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("duplicate")}>
                {t("templates.duplicate")}
              </Button>
              <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirm("delete")}>
                {t("common.delete")}
              </Button>
            </>
          )
        ) : (
          <>
            <Link href={`/outbox/${run.id}`} className="inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold text-ink ring-1 ring-line hover:bg-surface-muted">
              {t("actionList.openRun")}
            </Link>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("duplicate")}>
              {t("actionList.duplicateAsNew")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
