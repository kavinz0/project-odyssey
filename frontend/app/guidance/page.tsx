import type { Metadata } from "next";
import { Suspense } from "react";
import { GuidancePage } from "@/components/analysis/guidance";

export const metadata: Metadata = { title: "Guidance systems" };
export default function Page() {
  return (
    <Suspense>
      <GuidancePage />
    </Suspense>
  );
}
