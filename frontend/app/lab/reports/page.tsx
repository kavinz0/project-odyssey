import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportsPage } from "@/components/reports/reports";

export const metadata: Metadata = { title: "Technical Reports" };
export default function Page() {
  return (
    <Suspense>
      <ReportsPage />
    </Suspense>
  );
}
