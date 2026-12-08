import { Suspense } from "react";
import { RunScreen } from "./RunScreen";

export default function RunPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <RunScreen />
    </Suspense>
  );
}
