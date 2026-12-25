import type { Metadata } from "next";
import { ModelPage } from "@/components/lab/model-page";

export const metadata: Metadata = { title: "Model and limits" };
export default function Page() {
  return <ModelPage />;
}
