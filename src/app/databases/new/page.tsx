"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ColumnRow, draftToInput, newDraftColumn, type DraftColumn } from "@/components/ColumnBuilder";
import { IconPlus } from "@/components/icons";
import { Button, Card, ErrorText, Input, Label, PageHeader, Textarea } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";

export default function NewDatabasePage() {
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [columns, setColumns] = useState<DraftColumn[]>([
    { name: t("newDatabase.defaultName"), type: "text", required: true, options: "" },
    { name: t("newDatabase.defaultEmail"), type: "email", required: false, options: "" },
    { name: t("newDatabase.defaultPhone"), type: "phone", required: false, options: "" },
  ]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const update = (i: number, c: DraftColumn) => setColumns((cs) => cs.map((x, j) => (j === i ? c : x)));
  const move = (i: number, dir: -1 | 1) =>
    setColumns((cs) => {
      const j = i + dir;
      if (j < 0 || j >= cs.length) return cs;
      const next = [...cs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const { id } = await api<{ id: number }>("/api/databases", {
        method: "POST",
        json: { name, description, columns: columns.filter((c) => c.name.trim()).map(draftToInput) },
      });
      router.push(`/databases/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("newDatabase.title")} />
      <Card className="space-y-4 p-6">
        <label className="block">
          <Label>{t("newDatabase.name")}</Label>
          <Input className="w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("newDatabase.namePlaceholder")} autoFocus />
        </label>
        <label className="block">
          <Label hint={t("common.optional")}>{t("newDatabase.description")}</Label>
          <Textarea className="w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </Card>
      <Card className="space-y-3 p-6">
        <div className="mb-1">
          <h2 className="text-lg font-bold tracking-tight">{t("newDatabase.columns")}</h2>
          <p className="text-sm text-ink-muted">
            {t("newDatabase.columnsHelp")}
          </p>
        </div>
        {columns.map((c, i) => (
          <ColumnRow
            key={i}
            value={c}
            onChange={(v) => update(i, v)}
            onMove={(d) => move(i, d)}
            onRemove={columns.length > 1 ? () => setColumns((cs) => cs.filter((_, j) => j !== i)) : undefined}
          />
        ))}
        <Button variant="ghost" onClick={() => setColumns((cs) => [...cs, newDraftColumn()])}>
          <IconPlus size={15} />
          {t("newDatabase.addColumn")}
        </Button>
      </Card>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button onClick={() => router.push("/")}>{t("common.cancel")}</Button>
        <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
          {saving ? t("newDatabase.creating") : t("newDatabase.create")}
        </Button>
      </div>
    </form>
  );
}
