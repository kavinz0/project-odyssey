import type { Metadata } from "next";
import { Suspense } from "react";
import { ExperimentResultsPage } from "@/components/analysis/experiments";

export const metadata: Metadata = { title: "Experimental results" };
export default function Page() {
  return (
    <Suspense>
      <ExperimentResultsPage />
    </Suspense>
  );
}
