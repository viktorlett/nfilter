"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ColumnRow, draftToInput, newDraftColumn, type DraftColumn } from "./ColumnBuilder";
import { Badge, Button, ErrorText, Input, Modal } from "./ui";
import { toast } from "./Toaster";
import { api } from "@/lib/client";
import { COLUMN_TYPE_LABELS, type Column, type DatabaseDetail } from "@/lib/types";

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
    <Modal open={open} onClose={onClose} title={`Columns of ${db.name}`} wide>
      <div className="space-y-5">
        <ErrorText>{error}</ErrorText>
        <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {db.columns.map((c, i) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <Input
                className="h-8 min-w-40 flex-1"
                defaultValue={c.name}
                onBlur={(e) => e.target.value.trim() !== c.name && patch(c, { name: e.target.value.trim() })}
              />
              <Badge>{COLUMN_TYPE_LABELS[c.type]}</Badge>
              <code className="text-xs text-neutral-400">{`{{${c.key}}}`}</code>
              {c.type === "select" && (
                <Input
                  className="h-8 min-w-48 flex-1 text-xs"
                  defaultValue={c.options.join(", ")}
                  title="Options, comma separated"
                  onBlur={(e) => {
                    const opts = e.target.value.split(",").map((o) => o.trim()).filter(Boolean);
                    if (opts.join(",") !== c.options.join(",")) patch(c, { options: opts });
                  }}
                />
              )}
              {c.type !== "boolean" && (
                <label className="flex items-center gap-1 text-xs text-neutral-600">
                  <input type="checkbox" checked={c.required} onChange={(e) => patch(c, { required: e.target.checked })} />
                  Required
                </label>
              )}
              <Button variant="ghost" size="sm" onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </Button>
              <Button variant="ghost" size="sm" onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </Button>
              {confirmDelete === c.id ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    run(() => api(`/api/databases/${db.id}/columns/${c.id}`, { method: "DELETE" }), `Deleted ${c.name}`).then(() =>
                      setConfirmDelete(null),
                    )
                  }
                >
                  Delete column and its data?
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(c.id)} aria-label="Delete column">
                  🗑
                </Button>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-neutral-500">
          A column&apos;s type can&apos;t change after it is created. Use the <code>{"{{key}}"}</code> shown above in message templates.
        </p>

        <div className="space-y-2 rounded-lg bg-neutral-50 p-3">
          <h3 className="text-sm font-medium">Add a column</h3>
          <ColumnRow value={draft} onChange={setDraft} />
          <Button
            variant="primary"
            size="sm"
            disabled={!draft.name.trim()}
            onClick={async () => {
              const ok = await run(
                () => api(`/api/databases/${db.id}/columns`, { method: "POST", json: draftToInput(draft) }),
                `Added ${draft.name}`,
              );
              if (ok) setDraft(newDraftColumn());
            }}
          >
            Add column
          </Button>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-red-200 p-3">
          <div className="text-sm">
            <p className="font-medium text-red-700">Delete database</p>
            <p className="text-neutral-500">Removes all rows, views and outbox history.</p>
          </div>
          {confirmDelete === "db" ? (
            <Button
              variant="danger"
              onClick={async () => {
                await api(`/api/databases/${db.id}`, { method: "DELETE" });
                router.push("/");
              }}
            >
              Yes, delete {db.name}
            </Button>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete("db")}>
              Delete…
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
