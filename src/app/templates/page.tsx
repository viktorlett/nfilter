"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IconMail, IconPlus } from "@/components/icons";
import { toast } from "@/components/Toaster";
import { Badge, Button, Card, Chip, ErrorText, Input, Label, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { RichTextEditor } from "@/components/RichTextEditor";
import { CHANNEL_TONE } from "@/lib/appearance";
import { htmlToText } from "@/lib/rich-text";
import { api } from "@/lib/client";
import { useI18n } from "@/i18n/client";
import { CHANNELS, type Channel, type MessageTemplate, type View } from "@/lib/types";

type Draft = { id: number | null; name: string; channel: Channel; subject: string; body: string; viewId: number | null; formId: number | null };

/** Message templates of the workspace: list, create, edit, duplicate and delete. */
export default function TemplatesPage() {
  const { t, dt } = useI18n();
  const [templates, setTemplates] = useState<MessageTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const load = useCallback(() => api<MessageTemplate[]>("/api/templates").then(setTemplates, (e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function duplicate(tpl: MessageTemplate) {
    const names = new Set(templates?.filter((x) => x.viewId === tpl.viewId).map((x) => x.name.toLowerCase()));
    let name = t("templates.copyName", { name: tpl.name });
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${t("templates.copyName", { name: tpl.name })} ${i}`;
    try {
      await api("/api/templates", { method: "POST", json: { name, channel: tpl.channel, subject: tpl.subject, body: tpl.body, viewId: tpl.viewId, formId: tpl.formId } });
      toast(t("templates.saved", { name }), "success");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function remove(tpl: MessageTemplate) {
    try {
      await api(`/api/templates/${tpl.id}`, { method: "DELETE" });
      toast(t("templates.deleted", { name: tpl.name }), "success");
      setConfirmDelete(null);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <div>
      <PageHeader
        title={t("templates.title")}
        subtitle={t("templates.subtitle")}
        actions={
          <Button variant="primary" onClick={() => setDraft({ id: null, name: "", channel: "email", subject: "", body: "", viewId: null, formId: null })}>
            <IconPlus size={16} />
            {t("templates.new")}
          </Button>
        }
      />
      <ErrorText>{error}</ErrorText>
      {!templates && !error && <Spinner />}
      {templates && templates.length === 0 && (
        <Card className="flex flex-col items-center px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <IconMail size={24} />
          </span>
          <p className="text-ink-muted">{t("templates.empty")}</p>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {templates?.map((tpl) => (
          <Card key={tpl.id} className="flex flex-col gap-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-base font-bold">{tpl.name}</h2>
              <Chip tone={CHANNEL_TONE[tpl.channel]}>{t(`channels.${tpl.channel}`)}</Chip>
            </div>
            <p className="text-xs text-ink-muted">
              {tpl.viewId && tpl.databaseId ? (
                <Link className="font-semibold text-accent-strong hover:underline" href={`/databases/${tpl.databaseId}?view=${tpl.viewId}`}>
                  {t("templates.onlyView", { view: tpl.viewName ?? "" })}
                </Link>
              ) : (
                <Badge>{t("templates.scopeWorkspace")}</Badge>
              )}
              <span className="ml-2">{t("templates.updatedAt", { when: dt(tpl.updatedAt) })}</span>
            </p>
            {tpl.formName && (
              <p>
                <Chip tone="pink">{t("templates.withForm", { form: tpl.formName })}</Chip>
              </p>
            )}
            {tpl.subject && <p className="truncate text-sm font-semibold">{tpl.subject}</p>}
            <p className="line-clamp-4 whitespace-pre-wrap text-sm text-ink-muted">{htmlToText(tpl.body)}</p>
            <div className="mt-auto flex flex-wrap gap-2 pt-2">
              <Button size="sm" onClick={() => setDraft({ id: tpl.id, name: tpl.name, channel: tpl.channel, subject: tpl.subject ?? "", body: tpl.body, viewId: tpl.viewId, formId: tpl.formId })}>
                {t("common.edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => duplicate(tpl)}>
                {t("templates.duplicate")}
              </Button>
              {confirmDelete === tpl.id ? (
                <Button size="sm" variant="danger" onClick={() => remove(tpl)}>
                  {t("templates.confirmDelete")}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirmDelete(tpl.id)}>
                  {t("common.delete")}
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      {draft && <TemplateEditor draft={draft} onClose={() => setDraft(null)} onSaved={() => (setDraft(null), load())} />}
    </div>
  );
}

function TemplateEditor({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState(draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A view template can link that view's form.
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    if (d.viewId) api<View>(`/api/views/${d.viewId}`).then(setView, () => {});
  }, [d.viewId]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const subject = d.channel === "email" ? d.subject : null;
      if (d.id) await api(`/api/templates/${d.id}`, { method: "PATCH", json: { name: d.name, subject, body: d.body, formId: d.viewId ? d.formId : undefined } });
      else await api("/api/templates", { method: "POST", json: { name: d.name, channel: d.channel, subject, body: d.body } });
      toast(t("templates.saved", { name: d.name }), "success");
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={d.id ? t("templates.editTitle") : t("templates.new")}
      wide
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={busy || !d.name.trim() || !d.body.trim() || (d.channel === "email" && !d.subject.trim())} onClick={save}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <Label>{t("templates.name")}</Label>
            <Input className="w-full" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </label>
          <label className="block">
            <Label>{t("templates.channel")}</Label>
            <Select className="w-full" value={d.channel} disabled={!!d.id} onChange={(e) => {
                const channel = e.target.value as Channel;
                // SMS and WhatsApp are plain text: keep the words of a rich-text body.
                setD({ ...d, channel, body: channel === "email" ? d.body : htmlToText(d.body) });
              }}>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {t(`channels.${c}`)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {d.viewId ? (
          view &&
          view.forms.length > 0 && (
            <label className="block">
              <Label hint={t("templates.formHint")}>{t("templates.form")}</Label>
              <Select className="w-full" value={d.formId ?? ""} onChange={(e) => setD({ ...d, formId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{t("templates.noForm")}</option>
                {view.forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </label>
          )
        ) : (
          <p className="text-xs text-ink-faint">{t("templates.viewOnlyForm")}</p>
        )}
        {d.channel === "email" && (
          <label className="block">
            <Label>{t("actions.subject")}</Label>
            <Input className="w-full" value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} placeholder={t("actions.subjectPlaceholder")} />
          </label>
        )}
        {d.channel === "email" ? (
          <div>
            <Label hint={t("templates.placeholderHint")}>{t("actions.message")}</Label>
            <RichTextEditor value={d.body} onChange={(body) => setD((prev) => ({ ...prev, body }))} minHeight="12rem" />
          </div>
        ) : (
          <label className="block">
            <Label hint={t("templates.placeholderHint")}>{t("actions.message")}</Label>
            <Textarea className="w-full font-mono text-xs" rows={8} value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} />
          </label>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
