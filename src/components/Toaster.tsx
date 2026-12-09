"use client";
import { useEffect, useState } from "react";

type Toast = { id: number; message: string; kind: "info" | "error" | "success" };
let listeners: ((t: Toast) => void)[] = [];
let nextId = 1;

export function toast(message: string, kind: Toast["kind"] = "info") {
  const t = { id: nextId++, message, kind };
  listeners.forEach((l) => l(t));
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const add = (t: Toast) => {
      setItems((xs) => [...xs, t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.kind === "error" ? 7000 : 3500);
    };
    listeners.push(add);
    return () => {
      listeners = listeners.filter((l) => l !== add);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={
            "pointer-events-auto max-w-sm rounded-2xl px-4 py-3 text-sm font-semibold shadow-pop " +
            (t.kind === "error" ? "bg-rose-600 text-white" : t.kind === "success" ? "bg-emerald-700 text-white" : "bg-ink text-white")
          }
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
