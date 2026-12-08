"use client";
import { useState } from "react";
import { Badge, cx } from "./ui";
import type { CellValue, Column, DataRecord } from "@/lib/types";
import { COLUMN_TYPE_LABELS } from "@/lib/types";
import { formatValue } from "@/lib/values";

export function DataGrid({
  columns,
  records,
  selected,
  onSelect,
  onSave,
  loading,
}: {
  columns: Column[];
  records: DataRecord[];
  selected: Set<number>;
  onSelect: (ids: Set<number>) => void;
  onSave: (recordId: number, key: string, value: CellValue | string) => Promise<boolean>;
  loading?: boolean;
}) {
  const [editing, setEditing] = useState<{ id: number; key: string } | null>(null);
  const allSelected = records.length > 0 && records.every((r) => selected.has(r.id));

  return (
    <div className={cx("overflow-auto rounded-lg border border-neutral-200 bg-white", loading && "opacity-60")}>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-neutral-50">
          <tr>
            <th className="w-9 border-b border-neutral-200 px-2">
              <input
                type="checkbox"
                aria-label="Select all rows on this page"
                checked={allSelected}
                onChange={() => onSelect(allSelected ? new Set() : new Set(records.map((r) => r.id)))}
              />
            </th>
            {columns.map((c) => (
              <th
                key={c.key}
                className="whitespace-nowrap border-b border-l border-neutral-200 px-3 py-2 text-left font-medium text-neutral-600"
              >
                {c.name}
                {c.required && <span className="text-red-500">*</span>}
                <span className="ml-1.5 text-[10px] font-normal uppercase tracking-wide text-neutral-400">
                  {COLUMN_TYPE_LABELS[c.type]}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.length === 0 && (
            <tr>
              <td colSpan={columns.length + 1} className="px-3 py-10 text-center text-neutral-400">
                No rows match.
              </td>
            </tr>
          )}
          {records.map((r) => (
            <tr key={r.id} className={cx("group", selected.has(r.id) ? "bg-blue-50/60" : "hover:bg-neutral-50")}>
              <td className="border-b border-neutral-100 px-2 text-center">
                <input
                  type="checkbox"
                  aria-label={`Select row ${r.id}`}
                  checked={selected.has(r.id)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (next.has(r.id)) next.delete(r.id);
                    else next.add(r.id);
                    onSelect(next);
                  }}
                />
              </td>
              {columns.map((c) => {
                const isEditing = editing?.id === r.id && editing.key === c.key;
                return (
                  <td
                    key={c.key}
                    className="max-w-xs border-b border-l border-neutral-100 px-0 py-0"
                    onClick={() => c.type !== "boolean" && !isEditing && setEditing({ id: r.id, key: c.key })}
                  >
                    {c.type === "boolean" ? (
                      <div className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          checked={r.data[c.key] === true}
                          onChange={(e) => onSave(r.id, c.key, e.target.checked)}
                        />
                      </div>
                    ) : isEditing ? (
                      <CellEditor
                        column={c}
                        initial={formatValue(r.data[c.key])}
                        onDone={async (v) => {
                          if (v !== null && v !== formatValue(r.data[c.key])) {
                            const ok = await onSave(r.id, c.key, v);
                            if (!ok) return;
                          }
                          setEditing(null);
                        }}
                      />
                    ) : (
                      <div className="min-h-8 cursor-text truncate px-3 py-1.5">
                        <CellDisplay column={c} value={r.data[c.key]} />
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CellDisplay({ column, value }: { column: Column; value: CellValue | undefined }) {
  if (value === null || value === undefined || value === "") return <span className="text-neutral-300"> </span>;
  if (column.type === "select") return <Badge tone="blue">{String(value)}</Badge>;
  if (column.type === "number") return <span className="tabular-nums">{Number(value).toLocaleString()}</span>;
  return <>{formatValue(value)}</>;
}

/** Inline editor. Calls onDone(value) on Enter/blur, onDone(null) on Escape. */
function CellEditor({ column, initial, onDone }: { column: Column; initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  const cls = "h-8 w-full border-0 bg-white px-3 text-sm outline-none ring-2 ring-inset ring-blue-400";
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") onDone(v);
    if (e.key === "Escape") onDone(null);
  };
  if (column.type === "select") {
    return (
      <select autoFocus className={cls} value={v} onChange={(e) => onDone(e.target.value)} onBlur={() => onDone(null)} onKeyDown={keys}>
        <option value="">—</option>
        {column.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  return (
    <input
      autoFocus
      className={cls}
      type={column.type === "number" ? "number" : column.type === "date" ? "date" : "text"}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v)}
      onKeyDown={keys}
    />
  );
}
