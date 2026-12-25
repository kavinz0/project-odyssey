import type { Metadata } from "next";
import { SpacecraftPage } from "@/components/spacecraft/spacecraft";

export const metadata: Metadata = { title: "Spacecraft" };
export default function Page() {
  return <SpacecraftPage />;
}
