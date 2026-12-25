import type { Metadata } from "next";
import { ConstraintsPage } from "@/components/analysis/constraints";

export const metadata: Metadata = { title: "Constraints" };
export default function Page() {
  return <ConstraintsPage />;
}
