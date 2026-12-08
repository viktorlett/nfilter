"use client";
import { Button, Input, Select } from "./ui";
import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type ColumnType } from "@/lib/types";

export interface DraftColumn {
  name: string;
  type: ColumnType;
  required: boolean;
  options: string; // comma separated, for select columns
}

export const newDraftColumn = (): DraftColumn => ({ name: "", type: "text", required: false, options: "" });

export const draftToInput = (c: DraftColumn) => ({
  name: c.name.trim(),
  type: c.type,
  required: c.required,
  options: c.type === "select" ? c.options.split(",").map((o) => o.trim()).filter(Boolean) : [],
});

export function ColumnRow({
  value,
  onChange,
  onRemove,
  onMove,
}: {
  value: DraftColumn;
  onChange: (c: DraftColumn) => void;
  onRemove?: () => void;
  onMove?: (dir: -1 | 1) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        className="min-w-40 flex-1"
        placeholder="Column name"
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      <Select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value as ColumnType })}>
        {COLUMN_TYPES.map((t) => (
          <option key={t} value={t}>
            {COLUMN_TYPE_LABELS[t]}
          </option>
        ))}
      </Select>
      {value.type === "select" && (
        <Input
          className="min-w-48 flex-1"
          placeholder="Options, comma separated"
          value={value.options}
          onChange={(e) => onChange({ ...value, options: e.target.value })}
        />
      )}
      <label className="flex items-center gap-1.5 text-sm text-neutral-600">
        <input
          type="checkbox"
          checked={value.required}
          disabled={value.type === "boolean"}
          onChange={(e) => onChange({ ...value, required: e.target.checked })}
        />
        Required
      </label>
      {onMove && (
        <>
          <Button variant="ghost" size="sm" onClick={() => onMove(-1)} aria-label="Move up">
            ↑
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onMove(1)} aria-label="Move down">
            ↓
          </Button>
        </>
      )}
      {onRemove && (
        <Button variant="ghost" size="sm" onClick={onRemove} aria-label="Remove column">
          ✕
        </Button>
      )}
    </div>
  );
}
