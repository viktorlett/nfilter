"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, ErrorText, Input, Label, Modal, PillTab, PillTabs, Select, Textarea } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import { formLinkValues, formPlaceholders, formsForRun } from "@/lib/forms";
import { renderHtmlTemplate } from "@/lib/rich-text";
import { renderTemplate } from "@/lib/template";
import { RichTextEditor, RichTextView, type RichTextHandle } from "./RichTextEditor";
import { toast } from "./Toaster";
import {
  CHANNELS,
  RECIPIENT_TYPES,
  type ActionRun,
  type Channel,
  type Column,
  type DataRecord,
  type MessageTemplate,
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
  totalCapped?: boolean;
  sample?: DataRecord;
  initialTab?: Tab;
  /** A saved action to open, edit and send. */
  draft?: ActionRun | null;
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
  totalCapped,
  sample,
  initialTab = "email",
  draft = null,
}: ActionModalProps) {
  const { t, n } = useI18n();
  const [tab, setTab] = useState<Tab>(draft?.channel ?? initialTab);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  useEffect(() => {
    api<ProviderStatus>("/api/providers").then(setProviders, () => {});
  }, []);

  return (
    <Modal open={open} onClose={onClose} title={t("actions.title", { name: view.name })} wide>
      <p className="mb-4 text-sm text-ink-muted">
        {t("actions.matchesBefore")}{" "}
        <strong className="text-ink">
          {n(total)}
          {totalCapped ? "+" : ""}
        </strong>{" "}
        {t("actions.matchesAfter")}
      </p>
      <PillTabs label={t("actions.title", { name: view.name })} className="mb-5 w-fit max-w-full">
        {([...CHANNELS, "export"] as Tab[]).map((option) => (
          <PillTab key={option} active={tab === option} onClick={() => setTab(option)}>
            {option === "export" ? t("actions.exportTab") : t("actions.sendTab", { channel: t(`channels.${option}`) })}
          </PillTab>
        ))}
      </PillTabs>
      {tab === "export" ? (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">{t("actions.exportHelp")}</p>
          <a href={`/api/databases/${databaseId}/export?viewId=${view.id}`}>
            <Button variant="primary">{t("actions.download")}</Button>
          </a>
        </div>
      ) : (
        <SendForm
          key={tab}
          channel={tab}
          view={view}
          columns={columns}
          total={total}
          totalCapped={totalCapped}
          sample={sample}
          provider={providers?.[tab]}
          draft={draft?.channel === tab ? draft : null}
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
  totalCapped,
  sample,
  provider,
  draft,
}: {
  draft: ActionRun | null;
  channel: Channel;
  view: View;
  columns: Column[];
  total: number;
  totalCapped?: boolean;
  sample?: DataRecord;
  provider?: { provider: string; ready: boolean; error: string | null };
}) {
  const { t } = useI18n();
  const channelName = t(`channels.${channel}`);
  const recipients = useMemo(() => columns.filter((c) => RECIPIENT_TYPES[channel].includes(c.type)), [columns, channel]);
  const [recipientKey, setRecipientKey] = useState(draft?.config.recipientKey ?? recipients[0]?.key ?? "");
  const [subject, setSubject] = useState(draft?.config.subject ?? "");
  const [body, setBody] = useState(draft?.config.body ?? "");
  const [dedupe, setDedupe] = useState(draft?.config.dedupe ?? true);
  // The saved action being edited; Save updates it and Send sends it.
  const [draftId, setDraftId] = useState<number | null>(draft?.id ?? null);
  const [drafts, setDrafts] = useState<ActionRun[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ActionRun | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const richRef = useRef<RichTextHandle>(null);
  const placeholders = useMemo(() => [...columns.map((c) => c.key), ...formPlaceholders(view.forms)], [columns, view.forms]);

  // Templates: picking one fills subject and body; edits stay local until "Update template".
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(draft?.templateId ?? null);
  const [saving, setSaving] = useState<null | { name: string; scope: "view" | "workspace"; formId: number | null }>(null);
  // The action's name, shown in the outbox. Picking a template suggests its name until the user types one.
  const [name, setName] = useState(draft?.name ?? "");
  const [nameTyped, setNameTyped] = useState(!!draft);
  const loadDrafts = useMemo(
    () => () =>
      api<ActionRun[]>(`/api/views/${view.id}/actions?status=draft`).then(
        (list) => setDrafts(list.filter((d) => d.channel === channel)),
        () => {},
      ),
    [view.id, channel],
  );
  useEffect(() => {
    loadDrafts();
  }, [loadDrafts]);

  function openDraft(id: number | null) {
    setDraftId(id);
    const d = drafts.find((x) => x.id === id);
    setName(d?.name ?? "");
    setNameTyped(!!d);
    setTemplateId(d?.templateId ?? null);
    setRecipientKey(d?.config.recipientKey ?? recipients[0]?.key ?? "");
    setSubject(d?.config.subject ?? "");
    setBody(d?.config.body ?? "");
    setDedupe(d?.config.dedupe ?? true);
  }

  const payload = () => ({ name: name.trim(), templateId, channel, recipientKey, subject: channel === "email" ? subject : undefined, body, dedupe });

  /** Save: keeps the action to send later; nothing is sent. */
  async function saveDraft() {
    setSavingDraft(true);
    setError("");
    try {
      const saved = draftId
        ? await api<ActionRun>(`/api/runs/${draftId}`, { method: "PATCH", json: payload() })
        : await api<ActionRun>(`/api/views/${view.id}/actions?save=1`, { method: "POST", json: payload() });
      setDraftId(saved.id);
      toast(t("actions.savedDraft", { name: saved.name }), "success");
      await loadDrafts();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingDraft(false);
    }
  }
  const loadTemplates = useMemo(
    () => () =>
      api<MessageTemplate[]>(`/api/templates?viewId=${view.id}`).then(
        (list) => setTemplates(list.filter((x) => x.channel === channel)),
        () => {},
      ),
    [view.id, channel],
  );
  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);
  const picked = templates.find((x) => x.id === templateId) ?? null;
  const changed = !!picked && (picked.body !== body || (channel === "email" && (picked.subject ?? "") !== subject));
  // {{form_link}} in the preview points to the template's form, as it will in the send.
  const sampleValues = useMemo(
    () => (sample ? { ...sample.data, ...formLinkValues(formsForRun(view.forms, picked?.formId ?? null), sample.data) } : null),
    [sample, view.forms, picked],
  );

  function pickTemplate(id: number | null) {
    setTemplateId(id);
    const tpl = templates.find((x) => x.id === id);
    if (!nameTyped) setName(tpl?.name ?? "");
    if (!tpl) return;
    setSubject(tpl.subject ?? "");
    setBody(tpl.body);
  }

  async function saveTemplate() {
    if (!saving) return;
    setError("");
    try {
      const created = await api<MessageTemplate>("/api/templates", {
        method: "POST",
        json: {
          name: saving.name.trim(),
          channel,
          subject: channel === "email" ? subject : null,
          body,
          viewId: saving.scope === "view" ? view.id : null,
          formId: saving.scope === "view" ? saving.formId : null,
        },
      });
      toast(t("templates.saved", { name: created.name }), "success");
      setSaving(null);
      await loadTemplates();
      setTemplateId(created.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function updateTemplate() {
    if (!picked) return;
    setError("");
    try {
      await api(`/api/templates/${picked.id}`, { method: "PATCH", json: { subject: channel === "email" ? subject : null, body } });
      toast(t("templates.updated", { name: picked.name }), "success");
      await loadTemplates();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const insert = (key: string) => {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    if (channel === "email") return richRef.current ? richRef.current.insert(token) : setBody((b) => b + token);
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
      // A saved action is updated with what is on screen, then sent; otherwise the action is sent at once.
      if (draftId) await api(`/api/runs/${draftId}`, { method: "PATCH", json: payload() });
      const run = draftId
        ? await api<ActionRun>(`/api/runs/${draftId}/send`, { method: "POST" })
        : await api<ActionRun>(`/api/views/${view.id}/actions`, { method: "POST", json: payload() });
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
        {t("actions.noRecipientColumn", {
          types: RECIPIENT_TYPES[channel].map((type) => t(`columnTypes.${type}`)).join(` ${t("common.or")} `),
          channel: channelName,
        })}
      </ErrorText>
    );
  }

  if (result) {
    const finished = result.status === "completed" || result.status === "failed";
    return (
      <div className="space-y-3">
        <p className="text-sm">
          {finished
            ? t("actions.runFinished", { channel: channelName, status: t(`runStatus.${result.status}`) })
            : t("actions.runInProgress", { channel: channelName })}{" "}
          {t("actions.via")} 
          <Badge>{result.provider}</Badge>
        </p>
        <RunPoller run={result} onUpdate={setResult} />
        <div className="flex gap-2 text-sm">
          <Badge tone="green">{t("counts.sent", { count: result.sent })}</Badge>
          <Badge tone="red">{t("counts.failed", { count: result.failed })}</Badge>
          <Badge tone="amber">{t("counts.skipped", { count: result.skipped })}</Badge>
          {!finished && <Badge tone="blue">{t(`runStatus.${result.status}`)}</Badge>}
        </div>
        <Link href={`/outbox/${result.id}`} className="text-sm text-accent-strong underline">
          {t("actions.seeOutbox")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {provider && (
        <p className="text-xs text-ink-muted">
          {t("actions.provider")} <Badge tone={provider.provider === "mock" ? "amber" : "green"}>{provider.provider}</Badge>
          {provider.provider === "mock" && ` ${t("actions.mockNote")}`}
          {provider.error && <span className="ml-1 text-rose-600">{provider.error}</span>}
        </p>
      )}
      {drafts.length > 0 && (
        <label className="block">
          <Label>{t("actions.savedActions")}</Label>
          <Select className="w-full" value={draftId ?? ""} onChange={(e) => openDraft(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t("actions.newAction")}</option>
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="block">
        <Label hint={t("actions.nameHint")}>{t("actions.name")}</Label>
        <Input
          className="w-full"
          maxLength={191}
          value={name}
          placeholder={t("actions.namePlaceholder")}
          onChange={(e) => {
            setName(e.target.value);
            setNameTyped(e.target.value.trim() !== "");
          }}
        />
      </label>
      <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-surface-muted p-3">
        <label className="block min-w-48 flex-1">
          <Label>{t("templates.use")}</Label>
          <Select className="w-full" value={templateId ?? ""} onChange={(e) => pickTemplate(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{templates.length ? t("templates.none") : t("templates.noneSaved")}</option>
            {templates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.viewId ? ` · ${t("templates.thisView")}` : ""}
                {x.formName ? ` · ${t("templates.withForm", { form: x.formName })}` : ""}
              </option>
            ))}
          </Select>
        </label>
        {changed && (
          <Button size="sm" onClick={updateTemplate}>
            {t("templates.update", { name: picked!.name })}
          </Button>
        )}
        {saving ? (
          <div className="flex flex-wrap items-end gap-2">
            <Input
              autoFocus
              className="h-9 w-44"
              aria-label={t("templates.name")}
              placeholder={t("templates.name")}
              value={saving.name}
              onChange={(e) => setSaving({ ...saving, name: e.target.value })}
            />
            <Select className="h-9" aria-label={t("templates.scope")} value={saving.scope} onChange={(e) => setSaving({ ...saving, scope: e.target.value as "view" | "workspace" })}>
              <option value="view">{t("templates.scopeView", { view: view.name })}</option>
              <option value="workspace">{t("templates.scopeWorkspace")}</option>
            </Select>
            {saving.scope === "view" && view.forms.length > 0 && (
              <Select
                className="h-9"
                aria-label={t("templates.form")}
                value={saving.formId ?? ""}
                onChange={(e) => setSaving({ ...saving, formId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">{t("templates.noForm")}</option>
                {view.forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {t("templates.withForm", { form: f.name })}
                  </option>
                ))}
              </Select>
            )}
            <Button size="sm" variant="primary" disabled={!saving.name.trim() || !body.trim()} onClick={saveTemplate}>
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSaving(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" disabled={!body.trim()} onClick={() => setSaving({ name: "", scope: "view", formId: view.forms[0]?.id ?? null })}>
            {t("templates.saveAs")}
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <Label>{t("actions.sendTo")}</Label>
          <Select className="w-full" value={recipientKey} onChange={(e) => setRecipientKey(e.target.value)}>
            {recipients.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm text-ink-muted">
          <input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} />
          {t("actions.dedupe")}
        </label>
      </div>
      {channel === "email" && (
        <label className="block">
          <Label>{t("actions.subject")}</Label>
          <Input className="w-full" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t("actions.subjectPlaceholder")} />
        </label>
      )}
      {channel === "email" ? (
        <div>
          <Label hint={t("actions.messageHint")}>{t("actions.message")}</Label>
          <RichTextEditor ref={richRef} value={body} onChange={setBody} />
        </div>
      ) : (
        <label className="block">
          <Label hint={t("actions.messageHint")}>{t("actions.message")}</Label>
          <Textarea ref={bodyRef} className="w-full font-mono text-xs" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
      )}
      <div className="flex flex-wrap gap-1">
        {placeholders.map((key) => (
          <button
            key={key}
            type="button"
            className={
              key.startsWith("form_link")
                ? "rounded border border-accent/30 bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] text-accent-strong"
                : "rounded border border-line bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-muted hover:bg-surface-muted"
            }
            onClick={() => insert(key)}
          >
            {`{{${key}}}`}
          </button>
        ))}
      </div>
      {sample && sampleValues && body && (
        <div className="rounded-2xl border border-line bg-surface-muted p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-ink-muted">
            {t("actions.previewFor", { recipient: String(sample.data[recipientKey] ?? t("actions.noRecipient")) })}
          </p>
          {channel === "email" && <p className="font-medium">{renderTemplate(subject, sampleValues)}</p>}
          {channel === "email" ? (
            <RichTextView html={renderHtmlTemplate(body, sampleValues)} />
          ) : (
            <p className="whitespace-pre-wrap break-words">{renderTemplate(body, sampleValues)}</p>
          )}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        {confirming ? (
          <>
            <Button onClick={() => setConfirming(false)}>{t("common.back")}</Button>
            <Button variant="danger" onClick={send} disabled={running}>
              {running
                ? t("actions.starting")
                : totalCapped
                  ? t("actions.confirmCapped", { count: total })
                  : t("actions.confirm", { count: total })}
            </Button>
          </>
        ) : (
          <>
            <span className="mr-auto self-center text-xs text-ink-muted">{t("actions.saveHint")}</span>
            <Button disabled={savingDraft || !name.trim() || !body.trim() || !recipientKey} onClick={saveDraft}>
              {savingDraft ? t("common.saving") : draftId ? t("actions.saveChanges") : t("common.save")}
            </Button>
            <Button
              variant="primary"
              disabled={!name.trim() || !body.trim() || (channel === "email" && !subject.trim()) || total === 0 || provider?.ready === false}
              onClick={() => setConfirming(true)}
            >
              {t("actions.send", { channel: channelName })}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Refreshes a run that is still queued or running in the background until it finishes. */
function RunPoller({ run, onUpdate }: { run: ActionRun; onUpdate: (r: ActionRun) => void }) {
  const active = run.status === "queued" || run.status === "running";
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      try {
        onUpdate((await api<{ run: ActionRun }>(`/api/runs/${run.id}`)).run);
      } catch {}
    }, 1500);
    return () => clearInterval(timer);
  }, [active, run.id, onUpdate]);
  return null;
}
