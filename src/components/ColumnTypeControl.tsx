"use client";
import { useState } from "react";
import { toast } from "./Toaster";
import { Button, ErrorText, Input, Select } from "./ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import { COLUMN_TYPES, type CellValue, type Column, type ColumnType } from "@/lib/types";

/** What the server says a type change does (PATCH …/columns/:id with type, see src/lib/column-retype.ts). */
interface RetypeReport {
  to: ColumnType;
  options: string[];
  rows: number;
  changed: number;
  problemCount: number;
  problems: { recordId: string; value: CellValue; error: string }[];
  viewsChanged: number;
  conditionsRemoved: number;
}

/**
 * The column's type, as a menu. Picking another type first checks the existing values (a dry run) and shows
 * what will happen; the change is made only after the user confirms.
 */
export function ColumnTypeControl({ databaseId, column, onChanged }: { databaseId: string; column: Column; onChanged: () => void }) {
  const { t } = useI18n();
  const [check, setCheck] = useState<RetypeReport | null>(null);
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/databases/${databaseId}/columns/${column.id}`;
  const optionList = () => options.split(",").map((o) => o.trim()).filter(Boolean);

  async function preview(type: ColumnType, opts?: string[]) {
    setError("");
    setBusy(true);
    try {
      const { retype } = await api<{ retype: RetypeReport }>(`${url}?dryRun=1`, { method: "PATCH", json: { type, ...(opts ? { options: opts } : {}) } });
      setCheck(retype);
      if (type === "select" && !opts) setOptions(retype.options.join(", "));
    } catch (e) {
      setError((e as Error).message);
      setCheck(null);
    } finally {
      setBusy(false);
    }
  }

  async function apply(clear: boolean) {
    if (!check) return;
    setBusy(true);
    setError("");
    try {
      await api(url, {
        method: "PATCH",
        json: { type: check.to, ...(check.to === "select" ? { options: optionList() } : {}), invalidValues: clear ? "clear" : "refuse" },
      });
      toast(t("columnType.changed", { name: column.name, type: t(`columnTypes.${check.to}`) }), "success");
      setCheck(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Select
        className="h-8 w-32 text-xs"
        aria-label={t("columnType.label", { name: column.name })}
        value={check?.to ?? column.type}
        disabled={busy}
        onChange={(e) => {
          const type = e.target.value as ColumnType;
          if (type === column.type) setCheck(null);
          else preview(type);
        }}
      >
        {COLUMN_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`columnTypes.${type}`)}
          </option>
        ))}
      </Select>
      {(check || error) && (
        <div className="basis-full space-y-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950 ring-1 ring-amber-200">
          {check && (
            <>
              <p className="font-semibold">
                {t("columnType.title", { name: column.name, from: t(`columnTypes.${column.type}`), to: t(`columnTypes.${check.to}`) })}
              </p>
              {check.to === "select" && (
                <label className="flex items-center gap-2">
                  {t("columns.options")}
                  <Input className="h-8 flex-1 text-xs" value={options} onChange={(e) => setOptions(e.target.value)} onBlur={() => preview("select", optionList())} />
                </label>
              )}
              <p>
                {check.problemCount === 0 ? t("columnType.allFit", { count: check.rows }) : t("columnType.problems", { count: check.problemCount })}
                {check.changed > 0 && ` ${t("columnType.rewritten", { count: check.changed })}`}
                {check.conditionsRemoved > 0 && ` ${t("columnType.filtersRemoved", { count: check.conditionsRemoved, views: check.viewsChanged })}`}
              </p>
              {check.problems.length > 0 && (
                <ul className="list-disc pl-5">
                  {check.problems.slice(0, 5).map((p) => (
                    <li key={p.recordId}>{p.error}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={busy || check.problemCount > 0} onClick={() => apply(false)}>
                  {t("columnType.change")}
                </Button>
                {check.problemCount > 0 && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => apply(true)}>
                    {t("columnType.clearAndChange", { count: check.problemCount })}
                  </Button>
                )}
                <Button size="sm" disabled={busy} onClick={() => setCheck(null)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </>
          )}
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </>
  );
}
