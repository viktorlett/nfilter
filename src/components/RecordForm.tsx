"use client";
import { useState } from "react";
import { Button, ErrorText, Input, Label, Modal, Select } from "./ui";
import { api, ApiError } from "@/lib/client";
import { useI18n } from "@/i18n/client";
import type { Column } from "@/lib/types";

export function NewRecordModal({
  open,
  onClose,
  databaseId,
  columns,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  databaseId: string;
  columns: Column[];
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError("");
    setErrors({});
    try {
      await api(`/api/databases/${databaseId}/records`, { method: "POST", json: { data: values } });
      setValues({});
      onCreated();
      onClose();
    } catch (e) {
      const fields = (e as ApiError).details as { fields?: Record<string, string> } | undefined;
      if (fields?.fields) setErrors(fields.fields);
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("record.title")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? t("common.saving") : t("record.add")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {columns.map((c) => (
          <label key={c.key} className="block">
            <Label hint={c.required ? t("common.required") : undefined}>{c.name}</Label>
            {c.type === "boolean" ? (
              <input
                type="checkbox"
                checked={values[c.key] === true}
                onChange={(e) => setValues({ ...values, [c.key]: e.target.checked })}
              />
            ) : c.type === "select" ? (
              <Select className="w-full" value={String(values[c.key] ?? "")} onChange={(e) => setValues({ ...values, [c.key]: e.target.value })}>
                <option value="">—</option>
                {c.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            ) : (
              <Input
                className="w-full"
                type={c.type === "number" ? "number" : c.type === "date" ? "date" : c.type === "email" ? "email" : "text"}
                value={String(values[c.key] ?? "")}
                onChange={(e) => setValues({ ...values, [c.key]: e.target.value })}
              />
            )}
            {errors[c.key] && <span className="mt-1 block text-xs font-medium text-rose-600">{errors[c.key]}</span>}
          </label>
        ))}
        <ErrorText>{error && !Object.keys(errors).length ? error : ""}</ErrorText>
      </div>
    </Modal>
  );
}
