"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, ErrorText, Input, Label, Modal, Select, Textarea, cx } from "./ui";
import { api } from "@/lib/client";
import { renderTemplate } from "@/lib/template";
import {
  CHANNEL_LABELS,
  CHANNELS,
  RECIPIENT_TYPES,
  type ActionRun,
  type Channel,
  type Column,
  type DataRecord,
  type View,
} from "@/lib/types";

type Tab = Channel | "export";
type ProviderStatus = Record<Channel, { provider: string; ready: boolean; error: string | null }>;

type ActionModalProps = {
  open: boolean;
  onClose: () => void;
  databaseId: number;
  view: View;
  columns: Column[];
  total: number;
  sample?: DataRecord;
  initialTab?: Tab;
};

/** Mounted only while open, so each opening starts from a clean form. */
export function ActionModal(props: ActionModalProps) {
  return props.open ? <ActionDialog {...props} /> : null;
}

function ActionDialog({
  open,
  onClose,
  databaseId,
  view,
  columns,
  total,
  sample,
  initialTab = "email",
}: ActionModalProps) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  useEffect(() => {
    api<ProviderStatus>("/api/providers").then(setProviders, () => {});
  }, []);

  return (
    <Modal open={open} onClose={onClose} title={`Actions on “${view.name}”`} wide>
      <p className="mb-4 text-sm text-neutral-500">
        This view currently matches <strong className="text-neutral-800">{total.toLocaleString()}</strong> rows. Actions run on
        the view&apos;s saved filter, at the moment you run them.
      </p>
      <div className="mb-4 flex gap-1 border-b border-neutral-200">
        {([...CHANNELS, "export"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              tab === t ? "border-neutral-900 font-medium text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800",
            )}
          >
            {t === "export" ? "Export CSV" : `Send ${CHANNEL_LABELS[t]}`}
          </button>
        ))}
      </div>
      {tab === "export" ? (
        <div className="space-y-3">
          <p className="text-sm text-neutral-600">Download every row of this view as CSV, with the database&apos;s column names as headers.</p>
          <a href={`/api/databases/${databaseId}/export?viewId=${view.id}`}>
            <Button variant="primary">Download CSV</Button>
          </a>
        </div>
      ) : (
        <SendForm
          key={tab}
          channel={tab}
          view={view}
          columns={columns}
          total={total}
          sample={sample}
          provider={providers?.[tab]}
        />
      )}
    </Modal>
  );
}

function SendForm({
  channel,
  view,
  columns,
  total,
  sample,
  provider,
}: {
  channel: Channel;
  view: View;
  columns: Column[];
  total: number;
  sample?: DataRecord;
  provider?: { provider: string; ready: boolean; error: string | null };
}) {
  const recipients = useMemo(() => columns.filter((c) => RECIPIENT_TYPES[channel].includes(c.type)), [columns, channel]);
  const [recipientKey, setRecipientKey] = useState(recipients[0]?.key ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [dedupe, setDedupe] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ActionRun | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const insert = (key: string) => {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    if (!el) return setBody((b) => b + token);
    const { selectionStart: s, selectionEnd: e } = el;
    setBody(body.slice(0, s) + token + body.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
    });
  };

  async function send() {
    setRunning(true);
    setError("");
    try {
      const run = await api<ActionRun>(`/api/views/${view.id}/actions`, {
        method: "POST",
        json: { channel, recipientKey, subject: channel === "email" ? subject : undefined, body, dedupe },
      });
      setResult(run);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
      setConfirming(false);
    }
  }

  if (!recipients.length) {
    return (
      <ErrorText>
        This database has no {RECIPIENT_TYPES[channel].join(" or ")} column, so there is no one to send {CHANNEL_LABELS[channel]} to. Add one
        under Columns.
      </ErrorText>
    );
  }

  if (result) {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          {CHANNEL_LABELS[channel]} run finished via <Badge>{result.provider}</Badge>
        </p>
        <div className="flex gap-2 text-sm">
          <Badge tone="green">{result.sent} sent</Badge>
          <Badge tone="red">{result.failed} failed</Badge>
          <Badge tone="amber">{result.skipped} skipped</Badge>
        </div>
        <Link href={`/outbox/${result.id}`} className="text-sm text-blue-700 underline">
          See every message in the outbox
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {provider && (
        <p className="text-xs text-neutral-500">
          Provider: <Badge tone={provider.provider === "mock" ? "amber" : "green"}>{provider.provider}</Badge>
          {provider.provider === "mock" && " (nothing is really sent; messages are logged and stored in the outbox)"}
          {provider.error && <span className="ml-1 text-red-600">{provider.error}</span>}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <Label>Send to column</Label>
          <Select className="w-full" value={recipientKey} onChange={(e) => setRecipientKey(e.target.value)}>
            {recipients.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm text-neutral-600">
          <input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} />
          Send once per recipient (skip duplicates)
        </label>
      </div>
      {channel === "email" && (
        <label className="block">
          <Label>Subject</Label>
          <Input className="w-full" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Hello {{name}}" />
        </label>
      )}
      <label className="block">
        <Label hint="use {{column_key}} to insert a row's value">Message</Label>
        <Textarea ref={bodyRef} className="w-full font-mono text-xs" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-1">
        {columns.map((c) => (
          <button
            key={c.key}
            type="button"
            className="rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600 hover:bg-neutral-100"
            onClick={() => insert(c.key)}
          >
            {`{{${c.key}}}`}
          </button>
        ))}
      </div>
      {sample && body && (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-neutral-500">
            Preview for {String(sample.data[recipientKey] ?? "(no recipient)")}
          </p>
          {channel === "email" && <p className="font-medium">{renderTemplate(subject, sample.data)}</p>}
          <p className="whitespace-pre-wrap">{renderTemplate(body, sample.data)}</p>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        {confirming ? (
          <>
            <Button onClick={() => setConfirming(false)}>Back</Button>
            <Button variant="danger" onClick={send} disabled={running}>
              {running ? "Sending…" : `Yes, send to up to ${total.toLocaleString()} rows`}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            disabled={!body.trim() || (channel === "email" && !subject.trim()) || total === 0 || provider?.ready === false}
            onClick={() => setConfirming(true)}
          >
            Send {CHANNEL_LABELS[channel]}…
          </Button>
        )}
      </div>
    </div>
  );
}
