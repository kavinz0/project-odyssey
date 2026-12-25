"use client";
import { api } from "@/lib/api";
import type { Algorithm } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** Summary, assumptions and limits of a control law, as the engine states them. */
export function LawNotes({ law }: { law: Algorithm }) {
  const model = useApi("model", api.model, 1e9);
  const g = model.data?.guidance[law];
  if (!g) return <div className="skeleton m-3 h-24" />;
  return (
    <div className="grid gap-2 text-ink-2">
      <p>{g.summary}</p>
      <p>
        <span className="text-ink">Assumes: </span>
        {g.assumptions}
      </p>
      <p>
        <span className="text-ink">Limits: </span>
        {g.limits}
      </p>
    </div>
  );
}

