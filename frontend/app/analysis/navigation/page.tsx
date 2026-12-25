import type { Metadata } from "next";
import { NavigationPage } from "@/components/analysis/navigation";

export const metadata: Metadata = { title: "Navigation and estimation" };
export default function Page() {
  return <NavigationPage />;
}
