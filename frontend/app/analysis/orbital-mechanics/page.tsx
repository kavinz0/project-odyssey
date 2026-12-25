import type { Metadata } from "next";
import { OrbitalPage } from "@/components/analysis/orbital";

export const metadata: Metadata = { title: "Orbital mechanics" };
export default function Page() {
  return <OrbitalPage />;
}
