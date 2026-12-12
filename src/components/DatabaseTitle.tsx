"use client";
import { useState } from "react";
import { toast } from "./Toaster";
import { Button, ErrorText, Input, Textarea } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import { changedMeta, cleanDatabaseMeta, DATABASE_NAME_MAX, type DatabaseMeta } from "@/lib/database-meta";

/**
 * The database's name and description, editable in place: click the name (or "Rename") to edit.
 * Enter saves (Ctrl/⌘+Enter in the description), Escape cancels.
 */
export function DatabaseTitle({
  databaseId,
  name,
  description,
  onSaved,
}: {
  databaseId: string;
  name: string;
  description: string | null;
  onSaved: (meta: DatabaseMeta) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [draftDescription, setDraftDescription] = useState(description ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function start() {
    setDraftName(name);
    setDraftDescription(description ?? "");
    setError("");
    setEditing(true);
  }

  function cancel() {
    setEditing(false);
    setError("");
  }

  async function save() {
    const cleaned = cleanDatabaseMeta(draftName, draftDescription);
    if (!cleaned.ok) {
      setError(t(`databaseTitle.${cleaned.code}`, { max: cleaned.max ?? 0 }));
      return;
    }
    const changes = changedMeta({ name, description }, cleaned.value);
    if (!Object.keys(changes).length) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const saved = await api<DatabaseMeta>(`/api/databases/${databaseId}`, { method: "PATCH", json: changes });
      onSaved({ name: saved.name, description: saved.description });
      setEditing(false);
      toast(changes.name ? t("databaseTitle.renamed", { name: saved.name }) : t("databaseTitle.descriptionSaved"), "success");
    } catch (e) {
      setError((e as Error).message);
      toast(t("databaseTitle.saveFailed"), "error");
    } finally {
      setSaving(false);
    }
  }

  const keys = (e: React.KeyboardEvent, multiline: boolean) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    } else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      save();
    }
  };

  if (!editing) {
    return (
      <div className="group">
        <div className="flex items-center gap-2">
          <h1 className="cursor-text text-2xl font-bold tracking-tight" title={t("databaseTitle.clickToRename")} onClick={start}>
            {name}
          </h1>
          <button
            type="button"
            onClick={start}
            className="rounded px-1.5 py-0.5 text-xs text-ink-faint opacity-0 transition group-hover:opacity-100 hover:bg-surface-muted hover:text-ink focus:opacity-100"
          >
            {t("databaseTitle.rename")}
          </button>
        </div>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
    );
  }

  return (
    <div className="w-full max-w-xl space-y-2">
      <Input
        autoFocus
        aria-label={t("databaseTitle.nameLabel")}
        value={draftName}
        maxLength={DATABASE_NAME_MAX}
        onChange={(e) => setDraftName(e.target.value)}
        onKeyDown={(e) => keys(e, false)}
        className="text-lg font-semibold"
      />
      <Textarea
        aria-label={t("databaseTitle.descriptionLabel")}
        placeholder={t("databaseTitle.descriptionPlaceholder")}
        rows={2}
        value={draftDescription}
        onChange={(e) => setDraftDescription(e.target.value)}
        onKeyDown={(e) => keys(e, true)}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button variant="primary" onClick={save} disabled={saving}>
          {saving ? t("common.saving") : t("common.save")}
        </Button>
        <Button onClick={cancel} disabled={saving}>
          {t("common.cancel")}
        </Button>
        <span className="self-center text-xs text-ink-faint">{t("databaseTitle.hint")}</span>
      </div>
    </div>
  );
}
