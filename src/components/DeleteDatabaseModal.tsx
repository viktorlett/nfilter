"use client";
import { useState } from "react";
import { toast } from "./Toaster";
import { Button, ErrorText, Input, Label, Modal } from "./ui";
import { useI18n } from "@/i18n/client";
import { api, ApiError } from "@/lib/client";
import { confirmNameMatches } from "@/lib/confirm";
import { parseDeleteBlockers, type DeleteBlocker } from "@/lib/database-delete-chain";

/**
 * Confirms deleting a database source: asks for its name, then deletes it with its views and rows.
 * When the database or one of its views has actions the server refuses (409); the blockers are listed here.
 */
export function DeleteDatabaseModal({ database, onClose, onDeleted }: { database: { id: number; name: string }; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [blockers, setBlockers] = useState<DeleteBlocker[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = confirmNameMatches(typed, database.name);

  async function remove() {
    if (!ok || busy) return;
    setBusy(true);
    setError("");
    setBlockers([]);
    try {
      await api(`/api/databases/${database.id}`, { method: "DELETE" });
      toast(t("columns.deletedDatabase", { name: database.name }), "success");
      onDeleted();
    } catch (e) {
      const found = e instanceof ApiError && e.status === 409 ? parseDeleteBlockers(e.details) : [];
      if (found.length) setBlockers(found);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("deleteDatabase.title", { name: database.name })}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="danger" disabled={!ok || busy || blockers.length > 0} onClick={remove}>
            {busy ? t("columns.deletingDatabase") : t("deleteDatabase.confirm")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p>{t("columns.deleteDatabaseHelp")}</p>
        {blockers.length > 0 ? (
          <div role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-rose-900 ring-1 ring-rose-100">
            <p className="font-semibold">{t("columns.deleteDatabaseBlocked", { name: database.name })}</p>
            <ul className="list-disc pl-5">
              {blockers.map((b) => (
                <li key={b.kind === "view" ? `v${b.viewId}` : "db"}>
                  {b.kind === "database" ? t("columns.blockedByDatabase", { count: b.actions }) : t("columns.blockedByView", { name: b.name, count: b.actions })}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <label className="block">
            <Label>{t("deleteView.typeName", { name: database.name })}</Label>
            <Input className="w-full" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Enter" && remove()} />
          </label>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
