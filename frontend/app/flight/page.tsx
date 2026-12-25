import type { Metadata } from "next";
import { Suspense } from "react";
import { MissionControl } from "@/components/mission/mission-control";

export const metadata: Metadata = { title: "Mission Control" };
export default function Page() {
  return (
    <Suspense>
      <MissionControl />
    </Suspense>
  );
}
