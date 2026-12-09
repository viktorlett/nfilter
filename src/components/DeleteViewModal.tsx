"use client";
import { useEffect, useState } from "react";
import { Button, ErrorText, Input, Label, Modal, Spinner } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import { confirmNameMatches } from "@/lib/confirm";
import type { View } from "@/lib/types";

type Impact = {
  viewColumns: number;
  cellValues: number;
  forms: number;
  templates: number;
  drafts: number;
  runs: number;
  messages: number;
  activeRuns: number;
  childViews: number;
};

/** Confirms deleting a view with all its data: shows what goes and asks for the view's name. */
export function DeleteViewModal({ view, onClose, onDeleted }: { view: View; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [impact, setImpact] = useState<Impact | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Impact>(`/api/views/${view.id}/impact`).then(setImpact, (e) => setError((e as Error).message));
  }, [view.id]);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/views/${view.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const items: [string, number][] = impact
    ? [
        [t("deleteView.viewColumns", { count: impact.viewColumns }), impact.viewColumns],
        [t("deleteView.cellValues", { count: impact.cellValues }), impact.cellValues],
        [t("deleteView.forms", { count: impact.forms }), impact.forms],
        [t("deleteView.templates", { count: impact.templates }), impact.templates],
        [t("deleteView.drafts", { count: impact.drafts }), impact.drafts],
        [t("deleteView.runs", { count: impact.runs }), impact.runs],
        [t("deleteView.messages", { count: impact.messages }), impact.messages],
      ]
    : [];
  const active = (impact?.activeRuns ?? 0) > 0;
  const ok = confirmNameMatches(typed, view.name);

  return (
    <Modal
      open
      onClose={onClose}
      title={t("deleteView.title", { name: view.name })}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="danger" disabled={!impact || active || !ok || busy} onClick={remove}>
            {busy ? t("deleteView.deleting") : t("deleteView.confirm")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        {!impact && !error && <Spinner />}
        {impact && (
          <>
            <p>{t("deleteView.intro")}</p>
            <ul className="space-y-1 rounded-2xl bg-rose-50 px-4 py-3 text-rose-900 ring-1 ring-rose-100">
              <li className="font-semibold">{t("deleteView.theView", { name: view.name })}</li>
              {items.map(([label, n]) => (
                <li key={label} className={n === 0 ? "text-rose-900/50" : undefined}>
                  {label}
                </li>
              ))}
            </ul>
            <p className="rounded-2xl bg-surface-muted px-4 py-3 text-ink-muted">
              {t("deleteView.kept")}
              {impact.childViews > 0 && <span className="mt-1 block">{t("deleteView.childViews", { count: impact.childViews })}</span>}
            </p>
            {active ? (
              <ErrorText>{t("deleteView.active", { count: impact.activeRuns })}</ErrorText>
            ) : (
              <label className="block">
                <Label>{t("deleteView.typeName", { name: view.name })}</Label>
                <Input className="w-full" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ok && remove()} />
              </label>
            )}
          </>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
