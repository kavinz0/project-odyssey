import type { ReactNode } from "react";
import { Tabbed } from "@/components/shell/rail";

export default function Layout({ children }: { children: ReactNode }) {
  return <Tabbed place="analysis">{children}</Tabbed>;
}
