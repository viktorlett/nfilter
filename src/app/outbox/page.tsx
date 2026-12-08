"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, ErrorText, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { CHANNEL_LABELS, type ActionRun } from "@/lib/types";

export default function OutboxPage() {
  const [runs, setRuns] = useState<ActionRun[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<ActionRun[]>("/api/runs").then(setRuns, (e) => setError(e.message));
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Outbox</h1>
        <p className="text-sm text-neutral-500">Every email, SMS and WhatsApp run started from a saved view.</p>
      </div>
      <ErrorText>{error}</ErrorText>
      {!runs && !error && <Spinner />}
      {runs && runs.length === 0 && <p className="text-sm text-neutral-500">Nothing sent yet. Open a view and choose Actions.</p>}
      {runs && runs.length > 0 && (
        <div className="overflow-auto rounded-lg border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2">Database / view</th>
                <th className="px-3 py-2">Provider</th>
                <th className="px-3 py-2">Result</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t border-neutral-100">
                  <td className="whitespace-nowrap px-3 py-2 text-neutral-500">{r.createdAt}</td>
                  <td className="px-3 py-2">{CHANNEL_LABELS[r.channel]}</td>
                  <td className="px-3 py-2">
                    {r.databaseName} / {r.viewName ?? <span className="text-neutral-400">(deleted view)</span>}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={r.provider === "mock" ? "amber" : "neutral"}>{r.provider}</Badge>
                  </td>
                  <td className="space-x-1 px-3 py-2">
                    <Badge tone="green">{r.sent} sent</Badge>
                    {r.failed > 0 && <Badge tone="red">{r.failed} failed</Badge>}
                    {r.skipped > 0 && <Badge tone="amber">{r.skipped} skipped</Badge>}
                    {r.status !== "completed" && <Badge tone="red">{r.status}</Badge>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/outbox/${r.id}`} className="text-blue-700 hover:underline">
                      Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
