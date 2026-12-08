"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Button, ErrorText, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import { CHANNEL_LABELS, type ActionMessage, type ActionRun } from "@/lib/types";

const PAGE = 100;

export function RunScreen() {
  const { runId } = useParams<{ runId: string }>();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ run: ActionRun; messages: ActionMessage[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ run: ActionRun; messages: ActionMessage[] }>(`/api/runs/${runId}?page=${page}`).then(setData, (e) => setError(e.message));
  }, [runId, page]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;
  const { run, messages } = data;
  const tone = { sent: "green", failed: "red", skipped: "amber" } as const;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/outbox" className="text-xs text-neutral-500 hover:text-neutral-800">
          ← Outbox
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">
          {CHANNEL_LABELS[run.channel]} to {run.viewName ?? "(deleted view)"}
        </h1>
        <p className="text-sm text-neutral-500">
          {run.databaseName} · {run.createdAt} · provider <Badge>{run.provider}</Badge> · {run.sent} sent, {run.failed} failed,{" "}
          {run.skipped} skipped of {run.total}
        </p>
      </div>
      <div className="overflow-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
            <tr>
              <th className="px-3 py-2">Recipient</th>
              <th className="px-3 py-2">Status</th>
              {run.channel === "email" && <th className="px-3 py-2">Subject</th>}
              <th className="px-3 py-2">Message</th>
              <th className="px-3 py-2">Note</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.id} className="border-t border-neutral-100 align-top">
                <td className="whitespace-nowrap px-3 py-2">{m.recipient ?? <span className="text-neutral-400">—</span>}</td>
                <td className="px-3 py-2">
                  <Badge tone={tone[m.status]}>{m.status}</Badge>
                </td>
                {run.channel === "email" && <td className="px-3 py-2">{m.subject}</td>}
                <td className="max-w-md whitespace-pre-wrap px-3 py-2 text-neutral-700">{m.body}</td>
                <td className="px-3 py-2 text-xs text-neutral-500">{m.error ?? m.providerMessageId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          ← Prev
        </Button>
        <Button size="sm" disabled={messages.length < PAGE} onClick={() => setPage(page + 1)}>
          Next →
        </Button>
      </div>
    </div>
  );
}
