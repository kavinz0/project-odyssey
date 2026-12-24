import type { Metadata } from "next";
import { DockingPage } from "@/components/analysis/docking";

export const metadata: Metadata = { title: "Docking simulator" };
export default function Page() {
  return <DockingPage />;
}
