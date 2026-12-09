"use client";
import { useMemo, useRef, useState } from "react";
import { Badge, Button, Chip, ErrorText, Input, Label, Modal, Select } from "./ui";
import { toast } from "./Toaster";
import { useI18n } from "@/i18n/client";
import { api, type ApiError } from "@/lib/client";
import { buildFormLink, checkFormUrl, detectProvider, parseGooglePrefill } from "@/lib/forms";
import { skippedRowsCsv, type SkippedRow } from "@/lib/skipped-rows";
import { FORM_PROVIDERS, type Column, type DataRecord, type FormProvider, type View, type ViewForm } from "@/lib/types";

type Props = {
  open: boolean;
  onClose: () => void;
  view: View;
  /** Database and view columns. */
  columns: Column[];
  sample?: DataRecord;
  onChanged: () => void;
};

type Mode = { kind: "list" } | { kind: "edit"; form: ViewForm | null } | { kind: "import"; form: ViewForm } | { kind: "webhook"; form: ViewForm; token?: string };

/** Lists the view's forms; links, edits and deletes them; imports responses; shows the webhook. */
export function FormsModal(props: Props) {
  return props.open ? <FormsDialog {...props} /> : null;
}

const PROVIDER_TONE: Record<FormProvider, "blue" | "green" | "neutral"> = { google: "blue", microsoft: "green", other: "neutral" };

function FormsDialog({ open, onClose, view, columns, sample, onChanged }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [error, setError] = useState("");
  const nameOf = (key: string) => columns.find((c) => c.key === key)?.name ?? key;

  async function remove(form: ViewForm) {
    try {
      await api(`/api/views/${view.id}/forms/${form.id}`, { method: "DELETE" });
      toast(t("forms.deleted", { name: form.name }), "success");
      setConfirmDelete(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const title =
    mode.kind === "edit"
      ? mode.form
        ? t("forms.editTitle", { name: mode.form.name })
        : t("forms.newTitle")
      : mode.kind === "import"
        ? t("forms.importTitle", { name: mode.form.name })
        : mode.kind === "webhook"
          ? t("forms.webhookTitle", { name: mode.form.name })
          : t("forms.title", { view: view.name });

  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      {mode.kind === "list" && (
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">{t("forms.help")}</p>
          {view.forms.length === 0 && <p className="rounded-2xl bg-surface-muted px-4 py-6 text-center text-sm text-ink-muted">{t("forms.empty")}</p>}
          <ul className="space-y-3">
            {view.forms.map((f, i) => (
              <li key={f.id} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{f.name}</span>
                  <Badge tone={PROVIDER_TONE[f.provider]}>{t(`forms.providers.${f.provider}`)}</Badge>
                  <code className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-ink-muted">{i === 0 ? "{{form_link}}" : `{{form_link:${f.key}}}`}</code>
                </div>
                <p className="mt-1 truncate text-xs text-ink-muted">{f.formUrl}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {t("forms.identifiedBy", { column: nameOf(f.identifierKey) })}
                  {f.provider === "google" && Object.keys(f.prefill).length > 0 && ` · ${t("forms.prefilled", { count: Object.keys(f.prefill).length })}`}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {sample && (
                    <a href={buildFormLink(f, sample.data)} target="_blank" rel="noreferrer noopener" tabIndex={-1}>
                      <Button size="sm">{t("forms.testLink")}</Button>
                    </a>
                  )}
                  <Button size="sm" onClick={() => setMode({ kind: "import", form: f })}>
                    {t("forms.importResponses")}
                  </Button>
                  <Button size="sm" onClick={() => setMode({ kind: "webhook", form: f })}>
                    {t("forms.webhook")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setMode({ kind: "edit", form: f })}>
                    {t("common.edit")}
                  </Button>
                  {confirmDelete === f.id ? (
                    <Button size="sm" variant="danger" onClick={() => remove(f)}>
                      {t("forms.confirmDelete")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirmDelete(f.id)}>
                      {t("common.delete")}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <ErrorText>{error}</ErrorText>
          <Button variant="primary" onClick={() => setMode({ kind: "edit", form: null })}>
            {t("forms.add")}
          </Button>
        </div>
      )}
      {mode.kind === "edit" && (
        <FormEditor
          view={view}
          columns={columns}
          form={mode.form}
          onCancel={() => setMode({ kind: "list" })}
          onSaved={(form, token) => {
            onChanged();
            setMode(token ? { kind: "webhook", form, token } : { kind: "list" });
          }}
        />
      )}
      {mode.kind === "import" && <ResponsesImport view={view} form={mode.form} onBack={() => setMode({ kind: "list" })} onImported={onChanged} />}
      {mode.kind === "webhook" && (
        <Webhook view={view} form={mode.form} token={mode.token} onToken={(token) => setMode({ ...mode, token })} onBack={() => setMode({ kind: "list" })} />
      )}
    </Modal>
  );
}

function FormEditor({
  view,
  columns,
  form,
  onCancel,
  onSaved,
}: {
  view: View;
  columns: Column[];
  form: ViewForm | null;
  onCancel: () => void;
  onSaved: (form: ViewForm, token?: string) => void;
}) {
  const { t } = useI18n();
  const emailCol = columns.find((c) => c.type === "email");
  const [name, setName] = useState(form?.name ?? "");
  const [provider, setProvider] = useState<FormProvider>(form?.provider ?? "google");
  const [formUrl, setFormUrl] = useState(form?.formUrl ?? "");
  const [identifierKey, setIdentifierKey] = useState(form?.identifierKey ?? emailCol?.key ?? columns[0]?.key ?? "");
  const [prefill, setPrefill] = useState<{ entryId: string; key: string; sample?: string }[]>(
    Object.entries(form?.prefill ?? {}).map(([entryId, key]) => ({ entryId, key })),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const urlCheck = formUrl.trim() ? checkFormUrl(provider, formUrl) : null;

  // Pasting a Google "pre-filled link" fills in the form's address and its fields.
  function onUrl(value: string) {
    const detected = detectProvider(value);
    if (value.trim()) setProvider(detected);
    const pre = detected === "google" ? parseGooglePrefill(value) : null;
    if (!pre) return setFormUrl(value);
    setFormUrl(pre.formUrl);
    setPrefill(
      pre.entries.map((e) => {
        // Guess the column from the sample value the user typed into Google's pre-fill page.
        const s = e.sample.trim().toLowerCase();
        const guess = columns.find((c) => c.name.toLowerCase() === s || c.key === s);
        return { entryId: e.entryId, key: guess?.key ?? "", sample: e.sample };
      }),
    );
  }

  async function save() {
    setBusy(true);
    setError("");
    const json = {
      name: name.trim(),
      provider,
      formUrl: formUrl.trim(),
      identifierKey,
      prefill: provider === "google" ? Object.fromEntries(prefill.filter((p) => p.entryId.trim() && p.key).map((p) => [p.entryId.trim(), p.key])) : {},
    };
    try {
      if (form) {
        const saved = await api<ViewForm>(`/api/views/${view.id}/forms/${form.id}`, { method: "PATCH", json });
        toast(t("forms.saved"), "success");
        onSaved(saved);
      } else {
        const { token, ...saved } = await api<ViewForm & { token: string }>(`/api/views/${view.id}/forms`, { method: "POST", json });
        toast(t("forms.created", { name: saved.name }), "success");
        onSaved(saved, token);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <Label>{t("forms.name")}</Label>
          <Input className="w-full" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("forms.namePlaceholder")} />
        </label>
        <label className="block">
          <Label>{t("forms.provider")}</Label>
          <Select className="w-full" value={provider} onChange={(e) => setProvider(e.target.value as FormProvider)}>
            {FORM_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {t(`forms.providers.${p}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <label className="block">
        <Label hint={provider === "google" ? t("forms.urlHintGoogle") : undefined}>{t("forms.url")}</Label>
        <Input className="w-full" value={formUrl} onChange={(e) => onUrl(e.target.value)} placeholder="https://docs.google.com/forms/d/e/…/viewform" />
        {urlCheck && !urlCheck.ok && <p className="mt-1 text-xs text-rose-600">{urlCheck.error}</p>}
      </label>
      <label className="block">
        <Label hint={t("forms.identifierHint")}>{t("forms.identifier")}</Label>
        <Select className="w-full" value={identifierKey} onChange={(e) => setIdentifierKey(e.target.value)}>
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </Select>
      </label>
      {provider === "google" ? (
        <div className="space-y-2 rounded-2xl bg-surface-muted p-4">
          <p className="text-sm font-semibold">{t("forms.prefillTitle")}</p>
          <p className="text-xs text-ink-muted">{t("forms.prefillHelp")}</p>
          {prefill.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input
                className="w-40 font-mono text-xs"
                aria-label={t("forms.entryId")}
                placeholder="entry id"
                value={p.entryId}
                onChange={(e) => setPrefill(prefill.map((x, j) => (j === i ? { ...x, entryId: e.target.value.replace(/^entry\./, "") } : x)))}
              />
              <span className="text-ink-faint">→</span>
              <Select aria-label={t("forms.prefillColumn")} value={p.key} onChange={(e) => setPrefill(prefill.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}>
                <option value="">{t("forms.pickColumn")}</option>
                {columns.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {p.sample && <span className="text-xs text-ink-faint">“{p.sample}”</span>}
              <Button size="sm" variant="ghost" aria-label={t("columnBuilder.remove")} onClick={() => setPrefill(prefill.filter((_, j) => j !== i))}>
                ✕
              </Button>
            </div>
          ))}
          <Button size="sm" onClick={() => setPrefill([...prefill, { entryId: "", key: "" }])}>
            {t("forms.addPrefill")}
          </Button>
        </div>
      ) : (
        <p className="rounded-2xl bg-surface-muted p-4 text-xs text-ink-muted">
          {provider === "microsoft" ? t("forms.microsoftNote") : t("forms.otherNote")}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button variant="primary" disabled={busy || !name.trim() || !urlCheck?.ok || !identifierKey} onClick={save}>
          {form ? t("common.save") : t("forms.add")}
        </Button>
      </div>
    </div>
  );
}

type Report = {
  fileOk: boolean;
  issues: string[];
  totalRows: number;
  matchedCount: number;
  skippedCount: number;
  skipped: SkippedRow[];
  header: string[];
  identifierHeader: string | null;
  timestampHeader: string | null;
  answers: { header: string; key: string | null; name: string; type: Column["type"]; isNew: boolean }[];
  ignored: string[];
  updated: number;
};

function ResponsesImport({ view, form, onBack, onImported }: { view: View; form: ViewForm; onBack: () => void; onImported: () => void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [createColumns, setCreateColumns] = useState(true);
  const [report, setReport] = useState<Report | null>(null);
  const [done, setDone] = useState<Report | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);
  const [error, setError] = useState("");
  const current = useRef<File | null>(null);

  async function run(kind: "check" | "import", picked: File | null = file, create = createColumns) {
    if (!picked) return;
    setBusy(kind);
    setError("");
    const body = new FormData();
    body.append("file", picked);
    const q = new URLSearchParams({ ...(kind === "check" ? { dryRun: "1" } : {}), ...(create ? { createColumns: "1" } : {}) });
    try {
      const res = await api<Report>(`/api/views/${view.id}/forms/${form.id}/responses?${q}`, { method: "POST", body });
      if (picked !== current.current) return;
      if (kind === "check") setReport(res);
      else {
        setDone(res);
        setReport(null);
        toast(t("forms.imported", { count: res.matchedCount }), "success");
        onImported();
      }
    } catch (e) {
      const details = (e as ApiError).details as Report | undefined;
      if (details?.issues) setReport(details);
      else setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const shown = done ?? report;
  const skippedHref = useMemo(() => {
    if (!shown?.skipped.length) return null;
    return URL.createObjectURL(new Blob([skippedRowsCsv(shown.header, shown.skipped)], { type: "text/csv;charset=utf-8" }));
  }, [shown]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">{t("forms.importHelp")}</p>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line-strong bg-surface-muted/60 px-6 py-6 text-center transition hover:border-accent/50">
        <span className="text-sm font-semibold">{file ? file.name : t("import.choose")}</span>
        <span className="text-xs text-ink-muted">{t("forms.importChooseHint")}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            current.current = picked;
            setFile(picked);
            setReport(null);
            setDone(null);
            if (picked) run("check", picked);
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-ink-muted">
        <input
          type="checkbox"
          checked={createColumns}
          onChange={(e) => {
            setCreateColumns(e.target.checked);
            if (file) run("check", file, e.target.checked);
          }}
        />
        {t("forms.createColumns")}
      </label>
      {shown && (
        <div className="space-y-3 rounded-2xl border border-line p-4 text-sm">
          {shown.issues.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-rose-700">
              {shown.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          ) : (
            <>
              <p className="font-semibold">
                {done ? t("forms.doneSummary", { count: done.matchedCount }) : t("forms.checkSummary", { count: shown.matchedCount })}
                {shown.skippedCount > 0 && ` · ${t("forms.skippedSummary", { count: shown.skippedCount })}`}
              </p>
              {shown.identifierHeader && <p className="text-xs text-ink-muted">{t("forms.matchedBy", { header: shown.identifierHeader })}</p>}
              <div className="flex flex-wrap gap-1.5">
                {shown.answers.map((a) => (
                  <Chip key={a.header} tone={a.isNew ? "pink" : "blue"}>
                    {a.name}
                    {a.isNew && ` · ${t("forms.newColumn", { type: t(`columnTypes.${a.type}`) })}`}
                  </Chip>
                ))}
              </div>
              {shown.ignored.length > 0 && <p className="text-xs text-ink-faint">{t("forms.ignored", { names: shown.ignored.join(", ") })}</p>}
              {skippedHref && (
                <a className="text-xs font-semibold text-accent-strong underline" href={skippedHref} download={`${form.name} - skipped.csv`}>
                  {t("import.downloadSkipped")}
                </a>
              )}
            </>
          )}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button onClick={onBack}>{t("common.back")}</Button>
        {!done && (
          <Button variant="primary" disabled={!file || busy !== null || !report?.fileOk || report.matchedCount === 0} onClick={() => run("import")}>
            {busy === "import" ? t("import.importing") : t("forms.importButton", { count: report?.matchedCount ?? 0 })}
          </Button>
        )}
      </div>
    </div>
  );
}

function Webhook({ view, form, token, onToken, onBack }: { view: View; form: ViewForm; token?: string; onToken: (t: string) => void; onBack: () => void }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const url = `${origin}/api/forms/${token ?? "<token>"}/responses`;
  const script = appsScript(url);

  async function rotate() {
    try {
      const res = await api<{ token: string }>(`/api/views/${view.id}/forms/${form.id}/token`, { method: "POST" });
      onToken(res.token);
      setConfirm(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast(t("forms.copied"), "success"));

  return (
    <div className="space-y-4 text-sm">
      <p className="text-ink-muted">{t("forms.webhookHelp")}</p>
      <div className="space-y-2 rounded-2xl bg-surface-muted p-4">
        <Label>{t("forms.webhookUrl")}</Label>
        <code className="block break-all rounded-xl bg-surface px-3 py-2 font-mono text-xs">{url}</code>
        {token ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => copy(url)}>
              {t("forms.copy")}
            </Button>
            <span className="text-xs font-semibold text-amber-700">{t("forms.tokenOnce")}</span>
          </div>
        ) : (
          <p className="text-xs text-ink-muted">{t("forms.tokenHidden")}</p>
        )}
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-muted">{t("forms.rotateWarning")}</span>
            <Button size="sm" variant="danger" onClick={rotate}>
              {t("forms.rotateConfirm")}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
            {t("forms.rotate")}
          </Button>
        )}
      </div>
      <details className="rounded-2xl border border-line p-4">
        <summary className="font-semibold">{t("forms.googleScriptTitle")}</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-ink-muted">
          <li>{t("forms.googleStep1")}</li>
          <li>{t("forms.googleStep2")}</li>
          <li>{t("forms.googleStep3")}</li>
        </ol>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-surface-muted p-3 font-mono text-[11px]">{script}</pre>
        <Button size="sm" className="mt-2" onClick={() => copy(script)}>
          {t("forms.copy")}
        </Button>
      </details>
      <details className="rounded-2xl border border-line p-4">
        <summary className="font-semibold">{t("forms.microsoftFlowTitle")}</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-ink-muted">
          <li>{t("forms.msStep1")}</li>
          <li>{t("forms.msStep2")}</li>
          <li>{t("forms.msStep3")}</li>
          <li>{t("forms.msStep4")}</li>
        </ol>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-surface-muted p-3 font-mono text-[11px]">{`{ "identifier": "<Responders' Email>", "answers": { "<Question title>": "<answer>" } }`}</pre>
      </details>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end">
        <Button onClick={onBack}>{t("common.back")}</Button>
      </div>
    </div>
  );
}

/** Google Apps Script for the form (Extensions > Apps Script), run on every submit. */
export function appsScript(webhookUrl: string): string {
  return `const WEBHOOK = "${webhookUrl}";

function onFormSubmit(e) {
  const answers = {};
  e.response.getItemResponses().forEach((r) => {
    answers[r.getItem().getTitle()] = r.getResponse();
  });
  UrlFetchApp.fetch(WEBHOOK, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({ identifier: e.response.getRespondentEmail(), answers: answers }),
  });
}`;
}
