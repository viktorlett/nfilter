"use client";
import { useEffect, useState } from "react";
import { Button, ErrorText, Modal, Spinner } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import type { Column, View } from "@/lib/types";

type Preview = {
  case: "new" | "conflict";
  column: { id: number; name: string; type: Column["type"] };
  target: { id: number; key: string; name: string; type: Column["type"] } | null;
  values: number;
  filled: number;
  overwritten: number;
  unchanged: number;
  skipped: number;
  skippedSample: { recordId: number; value: unknown; error: string }[];
  missingOptions: string[];
  typeDiffers: boolean;
};
type Result = Preview & { written: number; databaseColumn: Column; removedFromView: boolean };

/**
 * Merges a view column into the database. A new database column: confirm with Yes / Cancel. A database column
 * with that name already exists: an alert with what would be overwritten, and Force merge / Cancel.
 */
export function MergeColumnModal({ view, column, onClose, onMerged }: { view: View; column: Column; onClose: () => void; onMerged: (r: Result) => void }) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [remove, setRemove] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Preview>(`/api/views/${view.id}/columns/${column.id}/merge`).then(setPreview, (e) => setError((e as Error).message));
  }, [view.id, column.id]);

  async function merge() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      onMerged(
        await api<Result>(`/api/views/${view.id}/columns/${column.id}/merge`, {
          method: "POST",
          json: { force: preview.case === "conflict", removeFromView: remove },
        }),
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const conflict = preview?.case === "conflict";
  const typeName = (type: Column["type"]) => t(`columnTypes.${type}`);
  return (
    <Modal
      open
      onClose={onClose}
      title={conflict ? t("merge.conflictTitle", { name: preview!.target!.name }) : t("merge.title", { name: column.name })}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant={conflict ? "danger" : "primary"} disabled={!preview || busy} onClick={merge}>
            {conflict ? t("merge.force") : t("merge.yes")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {!preview && !error && <Spinner />}
        {preview && !conflict && <p>{t("merge.newIntro", { name: column.name, type: typeName(column.type), count: preview.values })}</p>}
        {preview && conflict && (
          <>
            <p className="rounded-2xl bg-rose-50 px-4 py-3 text-rose-900 ring-1 ring-rose-100">
              {t("merge.conflictIntro", { name: preview.target!.name })}
            </p>
            <ul className="space-y-1 rounded-2xl bg-surface-muted px-4 py-3">
              <li className={preview.overwritten ? "font-semibold text-red-700" : "text-ink-muted"}>{t("merge.overwritten", { count: preview.overwritten })}</li>
              <li className={preview.filled ? undefined : "text-ink-muted"}>{t("merge.filled", { count: preview.filled })}</li>
              <li className="text-ink-muted">{t("merge.unchanged", { count: preview.unchanged })}</li>
              {preview.missingOptions.length > 0 && <li>{t("merge.options", { options: preview.missingOptions.join(", ") })}</li>}
              {preview.typeDiffers && <li>{t("merge.typeDiffers", { from: typeName(preview.column.type), to: typeName(preview.target!.type) })}</li>}
            </ul>
          </>
        )}
        {preview && preview.skipped > 0 && (
          <div className="rounded-2xl bg-amber-50 px-4 py-3 text-amber-900 ring-1 ring-amber-100">
            <p className="font-semibold">{t("merge.skipped", { count: preview.skipped })}</p>
            <ul className="mt-1 text-xs">
              {preview.skippedSample.slice(0, 5).map((s) => (
                <li key={s.recordId}>
                  “{String(s.value)}”: {s.error}
                </li>
              ))}
            </ul>
          </div>
        )}
        {preview && (
          <>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
              <span>
                {t("merge.remove")}
                <span className="block text-xs text-ink-muted">{t("merge.removeHint")}</span>
              </span>
            </label>
            <p className="text-xs text-ink-muted">{conflict ? t("merge.noUndo") : t("merge.everywhere")}</p>
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
