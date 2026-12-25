import type { Metadata } from "next";
import { LearnPage } from "@/components/learn/index-page";

export const metadata: Metadata = { title: "Documentation" };
export default function Page() {
  return <LearnPage />;
}
