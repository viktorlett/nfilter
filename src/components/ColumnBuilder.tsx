"use client";
import { Button, Input, Select } from "./ui";
import { useI18n } from "@/i18n/client";
import { COLUMN_TYPES, type ColumnType } from "@/lib/types";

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
  hideRequired,
  lockType,
}: {
  value: DraftColumn;
  onChange: (c: DraftColumn) => void;
  onRemove?: () => void;
  onMove?: (dir: -1 | 1) => void;
  /** View columns are never required. */
  hideRequired?: boolean;
  /** An existing column's type can't change. */
  lockType?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        className="min-w-40 flex-1"
        placeholder={t("columnBuilder.columnName")}
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      <Select value={value.type} disabled={lockType} onChange={(e) => onChange({ ...value, type: e.target.value as ColumnType })}>
        {COLUMN_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`columnTypes.${type}`)}
          </option>
        ))}
      </Select>
      {value.type === "select" && (
        <Input
          className="min-w-48 flex-1"
          placeholder={t("columnBuilder.optionsPlaceholder")}
          value={value.options}
          onChange={(e) => onChange({ ...value, options: e.target.value })}
        />
      )}
      {!hideRequired && (
      <label className="flex items-center gap-1.5 text-sm text-ink-muted">
        <input
          type="checkbox"
          checked={value.required}
          disabled={value.type === "boolean"}
          onChange={(e) => onChange({ ...value, required: e.target.checked })}
        />
        {t("common.requiredCheckbox")}
      </label>
      )}
      {onMove && (
        <>
          <Button variant="ghost" size="sm" onClick={() => onMove(-1)} aria-label={t("common.moveUp")}>
            ↑
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onMove(1)} aria-label={t("common.moveDown")}>
            ↓
          </Button>
        </>
      )}
      {onRemove && (
        <Button variant="ghost" size="sm" onClick={onRemove} aria-label={t("columnBuilder.remove")}>
          ✕
        </Button>
      )}
    </div>
  );
}
