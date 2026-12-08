"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, ErrorText, Spinner } from "@/components/ui";
import { api } from "@/lib/client";
import type { DatabaseSummary } from "@/lib/types";

export default function HomePage() {
  const [dbs, setDbs] = useState<DatabaseSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DatabaseSummary[]>("/api/databases").then(setDbs, (e) => setError(e.message));
  }, []);

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Databases</h1>
          <p className="text-sm text-neutral-500">Define columns, import CSV, filter rows and save views to act on.</p>
        </div>
        <Link href="/databases/new">
          <Button variant="primary">+ New database</Button>
        </Link>
      </div>
      <ErrorText>{error}</ErrorText>
      {!dbs && !error && <Spinner />}
      {dbs && dbs.length === 0 && (
        <div className="rounded-xl border border-dashed border-neutral-300 p-12 text-center">
          <p className="mb-4 text-neutral-500">No databases yet.</p>
          <Link href="/databases/new">
            <Button variant="primary">Create your first database</Button>
          </Link>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {dbs?.map((db) => (
          <Link
            key={db.id}
            href={`/databases/${db.id}`}
            className="rounded-xl border border-neutral-200 bg-white p-5 transition hover:border-neutral-300 hover:shadow-sm"
          >
            <h2 className="font-semibold text-neutral-900">{db.name}</h2>
            {db.description && <p className="mt-1 line-clamp-2 text-sm text-neutral-500">{db.description}</p>}
            <p className="mt-3 text-xs text-neutral-500">
              {db.recordCount.toLocaleString()} rows · {db.viewCount} {db.viewCount === 1 ? "view" : "views"}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
