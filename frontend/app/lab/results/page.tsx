import type { Metadata } from "next";
import { Suspense } from "react";
import { ResultsPage } from "@/components/results/list";

export const metadata: Metadata = { title: "Mission Results" };
export default function Page() {
  return (
    <Suspense>
      <ResultsPage />
    </Suspense>
  );
}
