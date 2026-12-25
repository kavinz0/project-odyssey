import type { Metadata } from "next";
import { MissionHome } from "@/components/missions/home";

export const metadata: Metadata = { title: "Missions" };
export default function Page() {
  return <MissionHome />;
}
