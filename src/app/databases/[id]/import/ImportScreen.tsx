"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/Toaster";
import { IconChevronLeft, IconDownload, IconUpload } from "@/components/icons";
import { Button, Card, Chip, ErrorText, PageHeader, Spinner, StatusDot } from "@/components/ui";
import { COLUMN_TYPE_TONE } from "@/lib/appearance";
import { api, ApiError } from "@/lib/client";
import { useI18n } from "@/i18n/client";
import type { ColumnMatch } from "@/lib/header-match";
import { buildImportPreview } from "@/lib/import-preview";
import { skippedRowsCsv, type SkippedRow } from "@/lib/skipped-rows";
import type { Column, DatabaseDetail, RecordData } from "@/lib/types";

interface ImportResponse {
  ok: boolean;
  inserted: number;
  totalRows: number;
  issues: { row?: number; column?: string; message: string }[];
  /** CSV headers that match no column; their values are not imported. */
  ignored: string[];
  /** Which CSV header each database column was read from. */
  columns: ColumnMatch[];
  /** Dry run only: the first rows as they would be stored. */
  preview?: RecordData[];
  /** For a database without columns: the text columns the file's header makes. */
  newColumns?: string[];
  /** False when the file itself can't be imported (missing or ambiguous columns, unreadable). */
  fileOk: boolean;
  validCount: number;
  skippedCount: number;
  /** With skipInvalid: the skipped rows (capped) and the file's header, to download them as a CSV. */
  skipped?: SkippedRow[];
  header?: string[];
}

export function ImportScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const [db, setDb] = useState<DatabaseDetail | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [busy, setBusy] = useState<null | "check" | "import" | "skip">(null);
  const [done, setDone] = useState<ImportResponse | null>(null); // a finished import that skipped rows
  const current = useRef<File | null>(null); // the latest file picked, so a slow check of an older one is dropped
  const [error, setError] = useState("");

  useEffect(() => {
    api<DatabaseDetail>(`/api/databases/${id}`).then(setDb, (e) => setError(e.message));
  }, [id]);

  // "Check file" (dry run) validates and previews; it runs by itself when a file is picked. Import doesn't
  // require it: the server checks the whole file again and imports nothing if any row is invalid.
  // "skip" imports the valid rows and skips the rest; the page then offers the skipped rows as a CSV.
  async function upload(mode: "check" | "import" | "skip", picked: File | null = file) {
    if (!picked) return;
    setBusy(mode);
    setError("");
    const form = new FormData();
    form.append("file", picked);
    try {
      const query = mode === "check" ? "?dryRun=1" : mode === "skip" ? "?skipInvalid=1" : "";
      const res = await api<ImportResponse>(`/api/databases/${id}/import${query}`, { method: "POST", body: form });
      if (mode === "check") {
        if (picked === current.current) setResult(res);
        return;
      }
      const ignored = res.ignored.length ? ` · ${t("import.ignored", { count: res.ignored.length, names: res.ignored.join(", ") })}` : "";
      const skipped = res.skippedCount ? ` · ${t("counts.skipped", { count: res.skippedCount })}` : "";
      toast(t("import.imported", { count: res.inserted }) + skipped + ignored, "success");
      if (res.skippedCount) {
        setDone(res); // stay, so the skipped rows can be downloaded
        setResult(null);
      } else router.push(`/databases/${id}`);
    } catch (e) {
      const details = (e as ApiError).details as ImportResponse | undefined;
      if (details?.issues) setResult(details);
      else setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const preview = result?.ok && result.preview ? buildImportPreview(result.columns, result.preview) : null;

  if (!db) return error ? <ErrorText>{error}</ErrorText> : <Spinner />;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        back={
          <Link href={`/databases/${id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink">
            <IconChevronLeft size={14} />
            {db.name}
          </Link>
        }
        title={t("import.title", { name: db.name })}
        subtitle={db.columns.length ? t("import.help") : t("import.noColumnsHelp")}
      />

      <Card className="space-y-4 p-6">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-muted/60 px-6 py-8 text-center transition hover:border-accent/50 hover:bg-accent-soft/30">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-gradient text-white shadow-accent">
            <IconUpload size={22} />
          </span>
          <span className="text-sm font-semibold">{file ? file.name : t("import.choose")}</span>
          <span className="text-xs text-ink-muted">{t("import.chooseHint")}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const picked = e.target.files?.[0] ?? null;
              current.current = picked;
              setFile(picked);
              setResult(null);
              setDone(null);
              if (picked) upload("check", picked);
            }}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!file || busy !== null} onClick={() => upload("check")}>
            {busy === "check" ? t("import.checking") : t("import.check")}
          </Button>
          <Button variant="primary" disabled={!file || busy !== null || result?.ok === false} onClick={() => upload("import")}>
            {busy === "import"
              ? t("import.importing")
              : result?.ok
                ? t("import.importRows", { count: result.totalRows })
                : t("import.import")}
          </Button>
          <Button
            variant="primary"
            disabled={!file || busy !== null || result?.fileOk === false || result?.validCount === 0}
            onClick={() => upload("skip")}
          >
            {busy === "skip"
              ? t("import.importing")
              : result && !result.ok && result.fileOk
                ? t("import.importValid", { count: result.validCount })
                : t("import.importSkip")}
          </Button>
        </div>
        {done && <SkippedResult done={done} fileName={`${db.name} - ${t("import.skippedFileName")}.csv`} databaseId={id} />}
        {result && !result.ok && result.fileOk && (
          <p className="text-sm font-semibold text-ink">
            {t("import.validRowsCount", { count: result.validCount })} · {t("import.invalidRowsCount", { count: result.skippedCount })}
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        {result?.ok && (
          <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-100">{t("import.allMatch", { count: result.totalRows })}</p>
        )}
        {result?.newColumns && result.newColumns.length > 0 && (
          <p className="text-sm text-ink-muted">{t("import.newColumns", { count: result.newColumns.length, names: result.newColumns.join(", ") })}</p>
        )}
        {preview && <ImportPreviewTable preview={preview} />}
        {result && result.ignored?.length > 0 && (
          <p className="text-xs text-ink-muted">{t("import.ignored", { count: result.ignored.length, names: result.ignored.join(", ") })}</p>
        )}
        {result && !result.ok && (
          <div>
            <p className="mb-2 text-sm font-semibold text-rose-700">
              {t("import.mismatch", { count: result.issues.length })}
            </p>
            <div className="max-h-96 overflow-auto rounded-2xl ring-1 ring-rose-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-rose-50 text-left text-xs font-semibold text-rose-800">
                  <tr>
                    <th className="px-3.5 py-2">{t("import.line")}</th>
                    <th className="px-3.5 py-2">{t("import.column")}</th>
                    <th className="px-3.5 py-2">{t("import.problem")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.issues.map((i, n) => (
                    <tr key={n} className="border-t border-rose-100">
                      <td className="px-3.5 py-2 tabular-nums">{i.row ?? ""}</td>
                      <td className="px-3.5 py-2">{i.column ?? ""}</td>
                      <td className="px-3.5 py-2">{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {db.columns.length > 0 && <ExpectedColumns db={db} />}
    </div>
  );
}

/** The columns a file must have, with their formats, and the template download. */
function ExpectedColumns({ db }: { db: DatabaseDetail }) {
  const { t } = useI18n();
  const id = db.id;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-6 py-4">
        <h2 className="text-base font-bold">{t("import.expected")}</h2>
        <a href={`/api/databases/${id}/template`} tabIndex={-1}>
          <Button size="sm">
            <IconDownload size={14} />
            {t("import.template")}
          </Button>
        </a>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {db.columns.map((c: Column) => (
            <tr key={c.id} className="border-b border-line/70 last:border-0">
              <td className="px-6 py-2.5 font-semibold">
                <span className="inline-flex items-center gap-2">
                  <StatusDot tone={COLUMN_TYPE_TONE[c.type]} />
                  {c.name}
                  {c.required && <span className="text-accent">*</span>}
                </span>
              </td>
              <td className="px-3 py-2.5">
                <Chip tone={COLUMN_TYPE_TONE[c.type]}>{t(`columnTypes.${c.type}`)}</Chip>
              </td>
              <td className="px-6 py-2.5 text-ink-muted">
                {c.type === "select" ? t("import.oneOf", { options: c.options.join(", ") }) : t(`import.formats.${c.type}`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-6 py-3 text-xs text-ink-muted">{t("import.requiredNote")}</p>
    </Card>
  );
}

function ImportPreviewTable({ preview }: { preview: ReturnType<typeof buildImportPreview> }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold">
        {t("import.preview")}
        <span className="ml-2 font-normal text-ink-muted">{t("import.previewRows", { count: preview.rows.length })}</span>
      </h2>
      <div className="max-h-96 overflow-auto rounded-2xl ring-1 ring-line">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-muted text-left text-xs text-ink-muted">
            <tr>
              {preview.columns.map((c) => (
                <th key={c.key} className="whitespace-nowrap px-3 py-1.5 align-bottom">
                  <div className="font-medium text-ink">{c.name}</div>
                  {c.renamed && <div className="font-normal text-ink-faint">{t("import.matchedFrom", { header: c.header })}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((cells, r) => (
              <tr key={r} className="border-t border-line">
                {cells.map((v, i) => (
                  <td key={i} className="max-w-xs truncate px-3 py-1.5">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {preview.missing.length > 0 && (
        <p className="text-xs text-ink-muted">{t("import.notInFile", { count: preview.missing.length, names: preview.missing.join(", ") })}</p>
      )}
    </div>
  );
}

/** After an import that skipped rows: the counts, and the skipped rows as a CSV to fix and import again. */
function SkippedResult({ done, fileName, databaseId }: { done: ImportResponse; fileName: string; databaseId: string }) {
  const { t } = useI18n();
  const rows = done.skipped ?? [];
  function download() {
    const blob = new Blob([skippedRowsCsv(done.header ?? [], rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="space-y-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-100" role="status">
      <p className="text-sm font-semibold text-emerald-900">
        {t("import.imported", { count: done.inserted })} · {t("counts.skipped", { count: done.skippedCount })}
      </p>
      <p className="text-xs text-emerald-900/80">{t("import.skippedHelp")}</p>
      {rows.length < done.skippedCount && (
        <p className="text-xs text-emerald-900/80">{t("import.skippedCapped", { shown: rows.length, total: done.skippedCount })}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {rows.length > 0 && (
          <Button size="sm" onClick={download}>
            <IconDownload size={14} />
            {t("import.downloadSkipped")}
          </Button>
        )}
        <Link href={`/databases/${databaseId}`} tabIndex={-1}>
          <Button size="sm" variant="primary">
            {t("import.openDatabase")}
          </Button>
        </Link>
      </div>
    </div>
  );
}
