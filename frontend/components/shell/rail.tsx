"use client";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSettings } from "@/lib/settings";
import { cx, Tip } from "../ui/basic";
import { isActive, NAV } from "./nav";

export function NavList({ open, onNavigate }: { open: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <ul className="flex flex-col py-1.5">
      {NAV.map((group, g) => (
        <li key={g} className={g ? "mt-1.5 border-t pt-1.5" : ""}>
          <ul>
            {group.map((n) => {
              const active = isActive(path, n.href);
              const link = (
                <Link
                  href={n.href}
                  aria-label={n.label}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                  className={cx(
                    "relative flex h-8.5 items-center gap-3 pl-3.5 transition-colors duration-100",
                    active ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface hover:text-ink",
                  )}
                >
                  {active && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 bg-chaser" />}
                  <n.icon size={17} strokeWidth={1.6} className="shrink-0" aria-hidden />
                  {open && <span className="truncate pr-3">{n.label}</span>}
                </Link>
              );
              return (
                <li key={n.href}>
                  {open ? (
                    link
                  ) : (
                    <Tip label={n.label} side="right">
                      {link}
                    </Tip>
                  )}
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function Rail() {
  const open = useSettings((s) => s.railOpen);
  const set = useSettings((s) => s.set);
  const Icon = open ? PanelLeftClose : PanelLeftOpen;
  return (
    <nav aria-label="Main" className={cx("pane hidden shrink-0 flex-col border-r md:flex", open ? "w-52" : "w-11.5")}>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <NavList open={open} />
      </div>
      <button
        type="button"
        onClick={() => set({ railOpen: !open })}
        aria-expanded={open}
        aria-label={open ? "Collapse navigation" : "Expand navigation"}
        title={open ? "Collapse navigation" : "Expand navigation"}
        className="flex h-9 shrink-0 items-center gap-3 border-t pl-3.5 text-ink-3 hover:text-ink"
      >
        <Icon size={17} strokeWidth={1.6} aria-hidden />
        {open && "Collapse"}
      </button>
    </nav>
  );
}
