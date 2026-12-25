import type { Metadata } from "next";
import { UncertaintyPage } from "@/components/analysis/uncertainty";

export const metadata: Metadata = { title: "Errors and uncertainty" };
export default function Page() {
  return <UncertaintyPage />;
}
