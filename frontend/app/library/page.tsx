import type { Metadata } from "next";
import { Suspense } from "react";
import { LibraryPage } from "@/components/library/library";

export const metadata: Metadata = { title: "Research Library" };
export default function Page() {
  return (
    <Suspense>
      <LibraryPage />
    </Suspense>
  );
}
