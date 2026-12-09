import { Suspense } from "react";
import { LoadingText } from "@/components/ui";
import { RunScreen } from "./RunScreen";

export default function RunPage() {
  return (
    <Suspense fallback={<LoadingText />}>
      <RunScreen />
    </Suspense>
  );
}
