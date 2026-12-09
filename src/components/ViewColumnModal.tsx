"use client";
import { useState } from "react";
import { ColumnRow, draftToInput, newDraftColumn, type DraftColumn } from "./ColumnBuilder";
import { MergeColumnModal } from "./MergeColumnModal";
import { Button, ErrorText, Modal } from "./ui";
import { toast } from "./Toaster";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import type { Column, View } from "@/lib/types";

type Props = {
  /** null: closed; "new": add a column; a column: edit it */
  target: Column | "new" | null;
  view: View;
  onClose: () => void;
  onChanged: () => void;
};

/** Adds, edits or deletes a column that exists only in one view. Mounted only while open, so its form starts fresh. */
export function ViewColumnModal(props: Props) {
  return props.target ? <ViewColumnDialog {...props} target={props.target} /> : null;
}

function ViewColumnDialog({ target, view, onClose, onChanged }: Props & { target: Column | "new" }) {
  const { t } = useI18n();
  const editing = target === "new" ? null : target;
  const [draft, setDraft] = useState<DraftColumn>(
    editing ? { name: editing.name, type: editing.type, required: false, options: editing.options.join(", ") } : newDraftColumn(),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [merging, setMerging] = useState(false);

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      toast(message, "success");
      onChanged();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = draftToInput(draft);
  const save = () =>
    editing
      ? run(
          () =>
            api(`/api/views/${view.id}/columns/${editing.id}`, {
              method: "PATCH",
              json: { name: input.name, ...(editing.type === "select" ? { options: input.options } : {}) },
            }),
          t("viewColumns.saved"),
        )
      : run(() => api(`/api/views/${view.id}/columns`, { method: "POST", json: { ...input, required: false } }), t("viewColumns.added", { name: input.name }));

  if (editing && merging) {
    return (
      <MergeColumnModal
        view={view}
        column={editing}
        onClose={() => setMerging(false)}
        onMerged={(r) => {
          toast(t("merge.done", { name: r.databaseColumn.name, count: r.written, overwritten: r.overwritten, skipped: r.skipped }), "success");
          onChanged();
          onClose();
        }}
      />
    );
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t("viewColumns.editTitle") : t("viewColumns.addTitle", { view: view.name })}
      wide
      footer={
        <>
          {editing &&
            (confirmDelete ? (
              <Button
                variant="danger"
                className="mr-auto"
                disabled={busy}
                onClick={() =>
                  run(() => api(`/api/views/${view.id}/columns/${editing.id}`, { method: "DELETE" }), t("viewColumns.deleted", { name: editing.name }))
                }
              >
                {t("viewColumns.confirmDelete")}
              </Button>
            ) : (
              <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setConfirmDelete(true)}>
                {t("viewColumns.delete")}
              </Button>
            ))}
          {editing && !confirmDelete && (
            <Button variant="ghost" onClick={() => setMerging(true)}>
              {t("merge.button")}
            </Button>
          )}
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={busy || !input.name} onClick={save}>
            {editing ? t("common.save") : t("viewColumns.add")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.name && !busy) save();
          }}
        >
          <ColumnRow value={draft} onChange={setDraft} hideRequired lockType={!!editing} />
        </form>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
