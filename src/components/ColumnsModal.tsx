"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ColumnRow, draftToInput, newDraftColumn, type DraftColumn } from "./ColumnBuilder";
import { Badge, Button, ErrorText, Input, Modal } from "./ui";
import { toast } from "./Toaster";
import { api } from "@/lib/client";
import type { Column, DatabaseDetail } from "@/lib/types";
import { useI18n } from "@/i18n/client";
import { isIndexable } from "@/lib/indexable";

export function ColumnsModal({
  open,
  onClose,
  db,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  db: DatabaseDetail;
  onChanged: () => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [draft, setDraft] = useState<DraftColumn>(newDraftColumn());
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<number | "db" | null>(null);

  async function run(fn: () => Promise<unknown>, success?: string) {
    setError("");
    try {
      await fn();
      if (success) toast(success, "success");
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  const patch = (c: Column, body: object) =>
    run(() => api(`/api/databases/${db.id}/columns/${c.id}`, { method: "PATCH", json: body }));

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= db.columns.length) return;
    const order = [...db.columns];
    [order[i], order[j]] = [order[j], order[i]];
    run(() =>
      Promise.all(
        order.map((c, pos) =>
          c.position === pos ? null : api(`/api/databases/${db.id}/columns/${c.id}`, { method: "PATCH", json: { position: pos } }),
        ),
      ),
    );
  };

  return (
    <Modal open={open} onClose={onClose} title={t("columns.title", { name: db.name })} wide>
      <div className="space-y-5">
        <ErrorText>{error}</ErrorText>
        <div className="divide-y divide-line rounded-2xl ring-1 ring-line">
          {db.columns.map((c, i) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <Input
                className="h-8 min-w-40 flex-1"
                defaultValue={c.name}
                onBlur={(e) => e.target.value.trim() !== c.name && patch(c, { name: e.target.value.trim() })}
              />
              <Badge>{t(`columnTypes.${c.type}`)}</Badge>
              <code className="text-xs text-ink-faint">{`{{${c.key}}}`}</code>
              {c.type === "select" && (
                <Input
                  className="h-8 min-w-48 flex-1 text-xs"
                  defaultValue={c.options.join(", ")}
                  title={t("columns.options")}
                  onBlur={(e) => {
                    const opts = e.target.value.split(",").map((o) => o.trim()).filter(Boolean);
                    if (opts.join(",") !== c.options.join(",")) patch(c, { options: opts });
                  }}
                />
              )}
              {isIndexable(c.type) && (
                <button
                  type="button"
                  className="rounded border border-line px-1.5 py-0.5 text-xs text-ink-muted hover:bg-surface-muted"
                  title={
                    c.indexStatus === "failed"
                      ? (c.indexError ?? t("columns.indexFailedHelp"))
                      : t("columns.indexHelp")
                  }
                  disabled={c.indexStatus === "building"}
                  onClick={() =>
                    run(
                      () => api(`/api/databases/${db.id}/columns/${c.id}/index`, { method: c.indexStatus === "ready" ? "DELETE" : "PUT" }),
                      c.indexStatus === "ready" ? t("columns.indexOffToast", { name: c.name }) : t("columns.indexingToast", { name: c.name }),
                    )
                  }
                >
                  {c.indexStatus === "ready"
                    ? t("columns.indexed")
                    : c.indexStatus === "building"
                      ? t("columns.indexing")
                      : c.indexStatus === "failed"
                        ? t("columns.indexFailed")
                        : t("columns.indexOff")}
                </button>
              )}
              {c.type !== "boolean" && (
                <label className="flex items-center gap-1 text-xs text-ink-muted">
                  <input type="checkbox" checked={c.required} onChange={(e) => patch(c, { required: e.target.checked })} />
                  {t("common.requiredCheckbox")}
                </label>
              )}
              <Button variant="ghost" size="sm" onClick={() => move(i, -1)} aria-label={t("common.moveUp")}>
                ↑
              </Button>
              <Button variant="ghost" size="sm" onClick={() => move(i, 1)} aria-label={t("common.moveDown")}>
                ↓
              </Button>
              {confirmDelete === c.id ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    run(() => api(`/api/databases/${db.id}/columns/${c.id}`, { method: "DELETE" }), t("columns.deleted", { name: c.name })).then(() =>
                      setConfirmDelete(null),
                    )
                  }
                >
                  {t("columns.confirmDelete")}
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(c.id)} aria-label={t("columns.delete")}>
                  🗑
                </Button>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-ink-muted">
          {t("columns.typeNoteBefore")} <code>{"{{key}}"}</code> {t("columns.typeNoteAfter")}
        </p>

        <div className="space-y-3 rounded-2xl bg-surface-muted p-4">
          <h3 className="text-sm font-medium">{t("columns.addTitle")}</h3>
          <ColumnRow value={draft} onChange={setDraft} />
          <Button
            variant="primary"
            size="sm"
            disabled={!draft.name.trim()}
            onClick={async () => {
              const ok = await run(
                () => api(`/api/databases/${db.id}/columns`, { method: "POST", json: draftToInput(draft) }),
                t("columns.added", { name: draft.name }),
              );
              if (ok) setDraft(newDraftColumn());
            }}
          >
            {t("columns.add")}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose-50/60 p-4 ring-1 ring-rose-200">
          <div className="text-sm">
            <p className="font-semibold text-rose-700">{t("columns.deleteDatabase")}</p>
            <p className="text-ink-muted">{t("columns.deleteDatabaseHelp")}</p>
          </div>
          {confirmDelete === "db" ? (
            <Button
              variant="danger"
              onClick={async () => {
                await api(`/api/databases/${db.id}`, { method: "DELETE" });
                router.push("/");
              }}
            >
              {t("columns.confirmDeleteDatabase", { name: db.name })}
            </Button>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete("db")}>
              {t("columns.deleteDatabaseButton")}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
