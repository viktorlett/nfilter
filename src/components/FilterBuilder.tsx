"use client";
import { IconPlus } from "./icons";
import { Button, Input, Select, cx } from "./ui";
import {
  OPERATORS_BY_TYPE,
  operatorSpec,
  type Column,
  type FilterCondition,
  type FilterGroup,
  type FilterNode,
  type Operator,
  type SortRule,
} from "@/lib/types";
import { useI18n } from "@/i18n/client";
import { operatorKey } from "@/i18n/keys";

export function newCondition(columns: Column[]): FilterCondition {
  const col = columns[0];
  return { type: "condition", columnKey: col?.key ?? "", operator: OPERATORS_BY_TYPE[col?.type ?? "text"][0].op, value: "" };
}

export function countConditions(g: FilterGroup): number {
  return g.children.reduce((n, c) => n + (c.type === "group" ? countConditions(c) : 1), 0);
}

export function FilterBuilder({
  columns,
  value,
  onChange,
  depth = 0,
}: {
  columns: Column[];
  value: FilterGroup;
  onChange: (g: FilterGroup) => void;
  depth?: number;
}) {
  const { t } = useI18n();
  const setChild = (i: number, node: FilterNode) =>
    onChange({ ...value, children: value.children.map((c, j) => (j === i ? node : c)) });
  const removeChild = (i: number) => onChange({ ...value, children: value.children.filter((_, j) => j !== i) });

  return (
    <div className={cx("space-y-2.5", depth > 0 && "rounded-2xl bg-surface-muted p-3 ring-1 ring-line")}>
      {value.children.length === 0 && depth === 0 && (
        <p className="text-sm text-ink-muted">{t("filter.none")}</p>
      )}
      {value.children.map((child, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className="w-20 shrink-0 pt-1.5 text-sm font-semibold text-ink-muted">
            {i === 0 ? (
              t("filter.where")
            ) : i === 1 ? (
              <Select
                className="h-8 w-full px-1.5 text-xs"
                value={value.conjunction}
                onChange={(e) => onChange({ ...value, conjunction: e.target.value as "and" | "or" })}
              >
                <option value="and">{t("filter.and")}</option>
                <option value="or">{t("filter.or")}</option>
              </Select>
            ) : (
              <span className="pl-2">{value.conjunction === "and" ? t("filter.andLower") : t("filter.orLower")}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            {child.type === "group" ? (
              <FilterBuilder columns={columns} value={child} onChange={(g) => setChild(i, g)} depth={depth + 1} />
            ) : (
              <ConditionRow columns={columns} value={child} onChange={(c) => setChild(i, c)} />
            )}
          </div>
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => removeChild(i)} aria-label={t("filter.remove")}>
            ✕
          </Button>
        </div>
      ))}
      <div className="flex gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={!columns.length}
          onClick={() => onChange({ ...value, children: [...value.children, newCondition(columns)] })}
        >
          <IconPlus size={14} />
          {t("filter.add")}
        </Button>
        {depth === 0 && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!columns.length}
            onClick={() =>
              onChange({
                ...value,
                children: [
                  ...value.children,
                  { type: "group", conjunction: value.conjunction === "and" ? "or" : "and", children: [newCondition(columns)] },
                ],
              })
            }
          >
            <IconPlus size={14} />
            {t("filter.addGroup")}
          </Button>
        )}
      </div>
    </div>
  );
}

function ConditionRow({
  columns,
  value,
  onChange,
}: {
  columns: Column[];
  value: FilterCondition;
  onChange: (c: FilterCondition) => void;
}) {
  const { t } = useI18n();
  const col = columns.find((c) => c.key === value.columnKey);
  const ops = col ? OPERATORS_BY_TYPE[col.type] : [];
  const spec = col ? operatorSpec(col.type, value.operator) : undefined;

  const changeColumn = (key: string) => {
    const next = columns.find((c) => c.key === key)!;
    const keepOp = operatorSpec(next.type, value.operator) && next.type === col?.type;
    onChange({
      type: "condition",
      columnKey: key,
      operator: keepOp ? value.operator : OPERATORS_BY_TYPE[next.type][0].op,
      value: keepOp ? value.value : "",
    });
  };
  const changeOperator = (op: Operator) => {
    const nextSpec = operatorSpec(col!.type, op)!;
    const multi = nextSpec.input === "multi";
    const cur = value.value;
    const v = multi ? (Array.isArray(cur) ? cur : cur ? [cur] : []) : Array.isArray(cur) ? (cur[0] ?? "") : (cur ?? "");
    onChange({ ...value, operator: op, value: v });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select className="h-8 text-xs" value={value.columnKey} onChange={(e) => changeColumn(e.target.value)}>
        {!col && <option value={value.columnKey}>{t("filter.deletedColumn")}</option>}
        {columns.map((c) => (
          <option key={c.key} value={c.key}>
            {c.name}
          </option>
        ))}
      </Select>
      {col && (
        <Select className="h-8 text-xs" value={value.operator} onChange={(e) => changeOperator(e.target.value as Operator)}>
          {ops.map((o) => (
            <option key={o.op} value={o.op}>
              {t(operatorKey(col.type, o.op))}
            </option>
          ))}
        </Select>
      )}
      {col && spec?.input === "single" && (
        col.type === "select" ? (
          <Select className="h-8 text-xs" value={String(value.value ?? "")} onChange={(e) => onChange({ ...value, value: e.target.value })}>
            <option value="">{t("common.choose")}</option>
            {col.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </Select>
        ) : (
          <Input
            className="h-8 min-w-40 flex-1 text-xs"
            type={col.type === "number" ? "number" : col.type === "date" ? "date" : "text"}
            placeholder={t("filter.value")}
            value={String(value.value ?? "")}
            onChange={(e) => onChange({ ...value, value: e.target.value })}
          />
        )
      )}
      {col && spec?.input === "multi" && (
        <div className="flex flex-wrap gap-1">
          {col.options.map((o) => {
            const list = Array.isArray(value.value) ? value.value : [];
            const on = list.includes(o);
            return (
              <button
                key={o}
                type="button"
                className={cx(
                  "rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                  on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-muted hover:text-ink",
                )}
                onClick={() => onChange({ ...value, value: on ? list.filter((x) => x !== o) : [...list, o] })}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SortBuilder({
  columns,
  value,
  onChange,
}: {
  columns: Column[];
  value: SortRule[];
  onChange: (s: SortRule[]) => void;
}) {
  const { t } = useI18n();
  const unused = columns.filter((c) => !value.some((s) => s.columnKey === c.key));
  return (
    <div className="space-y-2">
      {value.length === 0 && <p className="text-sm text-ink-muted">{t("filter.noSorts")}</p>}
      {value.map((s, i) => (
        <div key={i} className="flex items-center gap-2">
          <Select
            className="h-8 text-xs"
            value={s.columnKey}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, columnKey: e.target.value } : x)))}
          >
            {columns
              .filter((c) => c.key === s.columnKey || unused.includes(c))
              .map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
          </Select>
          <Select
            className="h-8 text-xs"
            value={s.direction}
            onChange={(e) =>
              onChange(value.map((x, j) => (j === i ? { ...x, direction: e.target.value as "asc" | "desc" } : x)))
            }
          >
            <option value="asc">{t("filter.asc")}</option>
            <option value="desc">{t("filter.desc")}</option>
          </Select>
          <Button variant="ghost" size="sm" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={t("filter.removeSort")}>
            ✕
          </Button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        disabled={!unused.length}
        onClick={() => onChange([...value, { columnKey: unused[0].key, direction: "asc" }])}
      >
        <IconPlus size={14} />
        {t("filter.addSort")}
      </Button>
    </div>
  );
}
