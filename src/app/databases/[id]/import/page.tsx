import { Suspense } from "react";
import { ImportScreen } from "./ImportScreen";

export default function ImportPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <ImportScreen />
    </Suspense>
  );
}
