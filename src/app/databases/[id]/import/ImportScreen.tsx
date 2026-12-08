"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "@/components/Toaster";
import { Badge, Button, ErrorText, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/client";
import { COLUMN_TYPE_LABELS, type Column, type ColumnType, type DatabaseDetail } from "@/lib/types";

const FORMAT: Record<ColumnType, string> = {
  text: "Any text",
  number: "e.g. 42 or -3.5 (no thousands separators)",
  email: "e.g. jane@example.com",
  phone: "Digits with optional +, e.g. +84901234567 (spaces, dashes and brackets are removed)",
  date: "YYYY-MM-DD, e.g. 2026-01-31",
  boolean: "true/false, yes/no, 1/0 (empty = false)",
  select: "One of the options",
};

interface ImportResponse {
  ok: boolean;
  inserted: number;
  totalRows: number;
  issues: { row?: number; column?: string; message: string }[];
}

export function ImportScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [db, setDb] = useState<DatabaseDetail | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [validated, setValidated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DatabaseDetail>(`/api/databases/${id}`).then(setDb, (e) => setError(e.message));
  }, [id]);

  async function upload(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await api<ImportResponse>(`/api/databases/${id}/import${dryRun ? "?dryRun=1" : ""}`, { method: "POST", body: form });
      setResult(res);
      if (dryRun) setValidated(true);
      else {
        toast(`Imported ${res.inserted.toLocaleString()} rows`, "success");
        router.push(`/databases/${id}`);
      }
    } catch (e) {
      const details = (e as ApiError).details as ImportResponse | undefined;
      if (details?.issues) setResult(details);
      else setError((e as Error).message);
      setValidated(false);
    } finally {
      setBusy(false);
    }
  }

  if (!db) return error ? <ErrorText>{error}</ErrorText> : <Spinner />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href={`/databases/${id}`} className="text-xs text-neutral-500 hover:text-neutral-800">
          ← {db.name}
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Import CSV into {db.name}</h1>
        <p className="text-sm text-neutral-500">
          The first row must be headers matching the column names below. Every value is checked against its column type, and
          nothing is imported unless the whole file is valid.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
          <h2 className="font-semibold">Expected columns</h2>
          <a href={`/api/databases/${id}/template`}>
            <Button size="sm">Download template</Button>
          </a>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {db.columns.map((c: Column) => (
              <tr key={c.id} className="border-b border-neutral-100 last:border-0">
                <td className="px-4 py-2 font-medium">
                  {c.name}
                  {c.required && <span className="ml-1 text-red-500">*</span>}
                </td>
                <td className="px-4 py-2">
                  <Badge>{COLUMN_TYPE_LABELS[c.type]}</Badge>
                </td>
                <td className="px-4 py-2 text-neutral-500">
                  {c.type === "select" ? `One of: ${c.options.join(", ")}` : FORMAT[c.type]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-neutral-100 px-4 py-2 text-xs text-neutral-500">
          * required. Optional columns may be left out of the file. Extra columns are rejected.
        </p>
      </div>

      <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
            setValidated(false);
          }}
          className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-neutral-900 file:px-3 file:py-2 file:text-sm file:text-white"
        />
        <div className="flex gap-2">
          <Button disabled={!file || busy} onClick={() => upload(true)}>
            {busy && !validated ? "Checking…" : "Check file"}
          </Button>
          <Button variant="primary" disabled={!file || busy || !validated} onClick={() => upload(false)}>
            {busy && validated ? "Importing…" : result?.ok ? `Import ${result.totalRows.toLocaleString()} rows` : "Import"}
          </Button>
        </div>
        <ErrorText>{error}</ErrorText>
        {result?.ok && validated && (
          <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            All {result.totalRows.toLocaleString()} rows match the database definition.
          </p>
        )}
        {result && !result.ok && (
          <div>
            <p className="mb-2 text-sm font-medium text-red-700">
              The file doesn&apos;t match the database definition ({result.issues.length} problem{result.issues.length === 1 ? "" : "s"}).
              Fix these and check again.
            </p>
            <div className="max-h-96 overflow-auto rounded-lg border border-red-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-red-50 text-left text-xs text-red-800">
                  <tr>
                    <th className="px-3 py-1.5">Line</th>
                    <th className="px-3 py-1.5">Column</th>
                    <th className="px-3 py-1.5">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {result.issues.map((i, n) => (
                    <tr key={n} className="border-t border-red-100">
                      <td className="px-3 py-1.5 tabular-nums">{i.row ?? ""}</td>
                      <td className="px-3 py-1.5">{i.column ?? ""}</td>
                      <td className="px-3 py-1.5">{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
