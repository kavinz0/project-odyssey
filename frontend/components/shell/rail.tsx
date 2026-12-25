"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "../ui/basic";
import { ANALYSIS, isActive, isTab, LAB, PLACES, SETTINGS, type NavItem, type Place } from "./nav";

function PlaceLink({ p, path }: { p: Place; path: string }) {
  const active = isActive(path, p);
  return (
    <Link
      href={p.href}
      aria-current={active ? "page" : undefined}
      title={p.hint}
      className={cx(
        "relative flex flex-1 flex-col items-center justify-center gap-1 px-1 text-center text-xs transition-colors duration-100 md:h-15.5 md:flex-none",
        active ? "text-ink md:bg-surface-2" : "text-ink-3 hover:text-ink md:hover:bg-surface",
      )}
    >
      {active && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 bg-chaser md:inset-x-auto md:inset-y-2 md:left-0 md:h-auto md:w-0.5" />}
      <p.icon size={20} strokeWidth={1.6} className={cx("shrink-0", active && "text-chaser-ink")} aria-hidden />
      {p.short ? (
        <>
          <span className="md:hidden">{p.short}</span>
          <span className="max-md:hidden">{p.label}</span>
        </>
      ) : (
        p.label
      )}
    </Link>
  );
}

/** The five places. A rail on the left, and a bar at the bottom of small screens. */
export function MainNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="pane flex h-14 shrink-0 border-t md:h-auto md:w-20 md:flex-col md:border-t-0 md:border-r">
      {PLACES.map((p) => (
        <PlaceLink key={p.href} p={p} path={path} />
      ))}
      <div className="hidden md:mt-auto md:block">
        <PlaceLink p={SETTINGS} path={path} />
      </div>
    </nav>
  );
}

/** Pages inside a place. */
export function Tabs({ label, items, children }: { label: string; items: NavItem[]; children?: ReactNode }) {
  const path = usePathname();
  const list = useRef<HTMLUListElement>(null);
  // On a narrow screen the row scrolls; keep the open page in view.
  useEffect(() => {
    const row = list.current;
    const on = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && on) row.scrollTo({ left: on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2 });
  }, [path]);
  return (
    <nav aria-label={label} className="pane flex h-11 shrink-0 items-stretch border-b">
      <ul ref={list} className="relative flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
        {items.map((n) => {
          const on = isTab(path, n, items);
          return (
            <li key={n.href} className="flex">
              <Link
                href={n.href}
                aria-current={on ? "page" : undefined}
                className={cx("relative flex items-center px-3.5 whitespace-nowrap transition-colors duration-100", on ? "font-medium text-ink" : "text-ink-3 hover:text-ink")}
              >
                {n.label}
                {on && <span aria-hidden className="absolute inset-x-3.5 bottom-0 h-0.5 bg-chaser" />}
              </Link>
            </li>
          );
        })}
      </ul>
      {children}
    </nav>
  );
}

/** Frame of a place with tabs. */
export function Tabbed({ place, children }: { place: "analysis" | "lab"; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <Tabs label={place === "lab" ? "Research Lab" : "Analysis"} items={place === "lab" ? LAB : ANALYSIS} />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
