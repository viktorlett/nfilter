import { Suspense } from "react";
import { LoadingText } from "@/components/ui";
import { ImportScreen } from "./ImportScreen";

export default function ImportPage() {
  return (
    <Suspense fallback={<LoadingText />}>
      <ImportScreen />
    </Suspense>
  );
}
