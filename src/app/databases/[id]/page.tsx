import { Suspense } from "react";
import { DatabaseScreen } from "./DatabaseScreen";

export default function DatabasePage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <DatabaseScreen />
    </Suspense>
  );
}
