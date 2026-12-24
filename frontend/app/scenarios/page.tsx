import type { Metadata } from "next";
import { Suspense } from "react";
import { ScenarioBuilder } from "@/components/scenarios/builder";

export const metadata: Metadata = { title: "Scenario builder" };
export default function Page() {
  return (
    <Suspense>
      <ScenarioBuilder />
    </Suspense>
  );
}
