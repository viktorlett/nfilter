"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ColumnRow, draftToInput, newDraftColumn, type DraftColumn } from "@/components/ColumnBuilder";
import { Button, ErrorText, Input, Label, Textarea } from "@/components/ui";
import { api } from "@/lib/client";

export default function NewDatabasePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [columns, setColumns] = useState<DraftColumn[]>([
    { name: "Name", type: "text", required: true, options: "" },
    { name: "Email", type: "email", required: false, options: "" },
    { name: "Phone", type: "phone", required: false, options: "" },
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
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">New database</h1>
      <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5">
        <label className="block">
          <Label>Name</Label>
          <Input className="w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Customers" autoFocus />
        </label>
        <label className="block">
          <Label hint="(optional)">Description</Label>
          <Textarea className="w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </div>
      <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5">
        <div>
          <h2 className="font-semibold">Columns</h2>
          <p className="text-sm text-neutral-500">
            CSV files imported into this database must use these column names as headers. Types are checked on import.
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
          + Add column
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <Button onClick={() => router.push("/")}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
          {saving ? "Creating…" : "Create database"}
        </Button>
      </div>
    </form>
  );
}
