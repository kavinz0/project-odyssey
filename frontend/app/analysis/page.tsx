import type { Metadata } from "next";
import { AnalysisOverview } from "@/components/analysis/overview";

export const metadata: Metadata = { title: "Analysis" };
export default function Page() {
  return <AnalysisOverview />;
}
