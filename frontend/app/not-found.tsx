import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex h-full flex-col justify-center gap-2 overflow-auto p-6 sm:px-16">
      <h1 className="text-xl">There is no page at this address</h1>
      <p className="max-w-md text-ink-2">The link may be old or mistyped. Your flights and scenarios are not affected.</p>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
        <Link href="/" className="text-link hover:underline">
          All missions
        </Link>
        <Link href="/lab/results" className="text-link hover:underline">
          Stored flights
        </Link>
        <Link href="/lab/learn" className="text-link hover:underline">
          Documentation
        </Link>
      </p>
    </div>
  );
}
