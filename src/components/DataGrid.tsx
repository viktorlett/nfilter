"use client";
import { useState } from "react";
import { IconPlus } from "./icons";
import { Chip, StatusDot, cx } from "./ui";
import { COLUMN_TYPE_TONE, toneFor } from "@/lib/appearance";
import type { CellValue, Column, DataRecord } from "@/lib/types";
import { useI18n } from "@/i18n/client";
import { formatValue } from "@/lib/values";

export function DataGrid({
  columns,
  records,
  selected,
  onSelect,
  onSave,
  loading,
  onAddColumn,
  onEditColumn,
}: {
  columns: Column[];
  records: DataRecord[];
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onSave: (recordId: string, key: string, value: CellValue | string) => Promise<boolean>;
  loading?: boolean;
  /** Shown while a view is open: adds a column that exists only in that view. */
  onAddColumn?: () => void;
  /** Opens a view column's settings from its header. */
  onEditColumn?: (column: Column) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<{ id: string; key: string } | null>(null);
  const allSelected = records.length > 0 && records.every((r) => selected.has(r.id));

  return (
    <div className={cx("max-h-[70vh] overflow-auto rounded-card bg-surface shadow-card transition-opacity", loading && "opacity-60")}>
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            <th className="w-10 border-b border-line py-2.5 pl-4 pr-1">
              <input
                type="checkbox"
                aria-label={t("grid.selectAll")}
                checked={allSelected}
                onChange={() => onSelect(allSelected ? new Set() : new Set(records.map((r) => r.id)))}
              />
            </th>
            {columns.map((c) => (
              <th key={c.key} className="border-b border-line px-1.5 py-2.5 text-left font-semibold text-ink">
                {c.viewId !== undefined ? (
                  <button
                    type="button"
                    onClick={() => onEditColumn?.(c)}
                    aria-label={t("viewColumns.edit", { name: c.name })}
                    title={`${t(`columnTypes.${c.type}`)} · ${t("viewColumns.badgeHint")}`}
                    className="flex w-full items-center gap-2 whitespace-nowrap rounded-xl bg-accent-soft/60 px-3 py-1.5 text-left border border-dashed border-accent/40 transition hover:bg-accent-soft"
                  >
                    <StatusDot tone={COLUMN_TYPE_TONE[c.type]} />
                    <span>{c.name}</span>
                    <span className="rounded-full bg-surface px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-accent-strong">
                      {t("viewColumns.badge")}
                    </span>
                  </button>
                ) : (
                  <div
                    className="flex items-center gap-2 whitespace-nowrap rounded-xl bg-surface-muted px-3 py-1.5"
                    title={t(`columnTypes.${c.type}`)}
                  >
                    <StatusDot tone={COLUMN_TYPE_TONE[c.type]} />
                    <span>{c.name}</span>
                    {c.required && <span className="text-accent">*</span>}
                    <span className="sr-only">({t(`columnTypes.${c.type}`)})</span>
                  </div>
                )}
              </th>
            ))}
            {onAddColumn && (
              <th className="w-px border-b border-line px-1.5 py-2.5 pr-4 text-left">
                <button
                  type="button"
                  onClick={onAddColumn}
                  className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-dashed border-accent/40 px-3 py-1.5 text-xs font-semibold text-accent-strong transition hover:bg-accent-soft/60"
                >
                  <IconPlus size={14} />
                  {t("viewColumns.add")}
                </button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {records.length === 0 && (
            <tr>
              <td colSpan={columns.length + (onAddColumn ? 2 : 1)} className="px-3 py-16 text-center text-ink-faint">
                {t("grid.noRows")}
              </td>
            </tr>
          )}
          {records.map((r) => (
            <tr key={r.id} className={cx("group", selected.has(r.id) ? "bg-accent-soft/50" : "hover:bg-surface-muted/70")}>
              <td className="border-b border-line/70 py-1 pl-4 pr-1 text-center">
                <input
                  type="checkbox"
                  aria-label={t("grid.selectRow", { id: String(r.id) })}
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
                    className="max-w-xs border-b border-line/70 px-1.5 py-0.5"
                    onClick={() => c.type !== "boolean" && !isEditing && setEditing({ id: r.id, key: c.key })}
                  >
                    {c.type === "boolean" ? (
                      <div className="px-3 py-2">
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
                      <div className="min-h-9 cursor-text truncate rounded-lg px-3 py-2 group-hover:bg-transparent">
                        <CellDisplay column={c} value={r.data[c.key]} />
                      </div>
                    )}
                  </td>
                );
              })}
              {onAddColumn && <td className="border-b border-line/70" />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CellDisplay({ column, value }: { column: Column; value: CellValue | undefined }) {
  const { n } = useI18n();
  if (value === null || value === undefined || value === "") return <span className="text-ink-faint"> </span>;
  if (column.type === "select") return <Chip tone={toneFor(String(value))}>{String(value)}</Chip>;
  if (column.type === "number") return <span className="tabular-nums">{n(Number(value))}</span>;
  return <>{formatValue(value)}</>;
}

/** Inline editor. Calls onDone(value) on Enter/blur, onDone(null) on Escape. */
function CellEditor({ column, initial, onDone }: { column: Column; initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  const cls = "h-9 w-full rounded-lg border-0 bg-surface px-3 text-sm outline-none ring-2 ring-inset ring-accent/60";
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
