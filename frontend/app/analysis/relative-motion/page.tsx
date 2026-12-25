import type { Metadata } from "next";
import { RendezvousPage } from "@/components/analysis/rendezvous";

export const metadata: Metadata = { title: "Rendezvous analysis" };
export default function Page() {
  return <RendezvousPage />;
}
