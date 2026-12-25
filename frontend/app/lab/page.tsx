import type { Metadata } from "next";
import { LabOverview } from "@/components/lab/overview";

export const metadata: Metadata = { title: "Research Lab" };
export default function Page() {
  return <LabOverview />;
}
