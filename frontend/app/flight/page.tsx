import type { Metadata } from "next";
import { Suspense } from "react";
import { FlightPage } from "@/components/flight/flight";

export const metadata: Metadata = { title: "Flight" };
export default function Page() {
  return (
    <Suspense>
      <FlightPage />
    </Suspense>
  );
}
