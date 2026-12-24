import type { Metadata } from "next";
import { ResultPage } from "@/components/results/detail";

export const metadata: Metadata = { title: "Mission Result" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ResultPage id={(await params).id} />;
}
