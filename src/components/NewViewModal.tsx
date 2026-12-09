"use client";
import { useState } from "react";
import { Button, ErrorText, Input, Modal } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import { splitFilter, stepDelta } from "@/lib/view-chain";
import { stripColumnRefs } from "@/lib/view-columns";
import type { FilterGroup, SortRule, View } from "@/lib/types";

type Props = {
  open: boolean;
  title: string;
  databaseId: number;
  /** The view on screen, or null for "All rows". */
  view: View | null;
  /** What the editor shows now. */
  filter: FilterGroup;
  sorts: SortRule[];
  /** The row limit being edited (null: every row). */
  limit: number | null;
  onClose: () => void;
  onCreated: (created: View) => void;
};

/**
 * Saves the current filter as a new view. From a view, by default as its next step: the view's saved filter
 * stays locked and the changes made on top of it become the new step, and the view's own columns come along.
 */
export function NewViewModal(props: Props) {
  return props.open ? <NewViewDialog {...props} /> : null;
}

function Check({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className={`flex items-start gap-2.5 text-sm ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function NewViewDialog({ title, databaseId, view, filter, sorts, limit, onClose, onCreated }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [asStep, setAsStep] = useState(view !== null);
  const [carry, setCarry] = useState(true);
  const [values, setValues] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const hasColumns = (view?.columns.length ?? 0) > 0;

  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      let json: object;
      if (view && asStep) {
        // The new step is what was changed on top of the view's own step; the view's whole filter is inherited.
        const step = stepDelta(splitFilter(filter, view.parentFilter).step, splitFilter(view.filter, view.parentFilter).step);
        // The step stays inside the view's rows anyway, so the view's own limit isn't repeated.
        const rowLimit = limit === view.rowLimit ? null : limit;
        json = { name: name.trim(), filter: step, sorts, rowLimit, fromViewId: view.id, carryColumns: carry, copyValues: carry && values };
      } else {
        // A view of its own starts without this view's columns, so conditions and sorts on them are left out.
        json = { name: name.trim(), rowLimit: limit, ...stripColumnRefs(filter, sorts, view?.columns.map((c) => c.key) ?? []) };
      }
      onCreated(await api<View>(`/api/databases/${databaseId}/views`, { method: "POST", json }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!name.trim() || busy} onClick={submit}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          className="w-full"
          autoFocus
          placeholder={t("database.viewNamePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        {view && (
          <div className="space-y-2.5 rounded-2xl bg-surface-muted px-4 py-3">
            <Check checked={asStep} onChange={setAsStep}>
              <span className="font-semibold">{t("viewSteps.asStep", { name: view.name })}</span>
              <span className="block text-xs text-ink-muted">{t("viewSteps.asStepHint")}</span>
            </Check>
            {asStep && hasColumns && (
              <div className="space-y-2.5 pl-6">
                <Check checked={carry} onChange={setCarry}>
                  {t("viewSteps.carry", { count: view.columns.length })}
                  <span className="block text-xs text-ink-muted">{view.columns.map((c) => c.name).join(", ")}</span>
                </Check>
                <Check checked={carry && values} disabled={!carry} onChange={setValues}>
                  {t("viewSteps.copyValues")}
                </Check>
              </div>
            )}
            {asStep && <p className="text-xs text-ink-muted">{t("viewSteps.snapshot")}</p>}
          </div>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
