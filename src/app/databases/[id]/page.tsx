import { Suspense } from "react";
import { LoadingText } from "@/components/ui";
import { DatabaseScreen } from "./DatabaseScreen";

export default function DatabasePage() {
  return (
    <Suspense fallback={<LoadingText />}>
      <DatabaseScreen />
    </Suspense>
  );
}
