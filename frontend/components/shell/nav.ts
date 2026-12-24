import {
  BookOpen, ChartSpline, Combine, FileText, Gauge, GraduationCap, LayoutDashboard, ListChecks, Orbit, Radar,
  Settings, SlidersHorizontal, Waypoints, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

export const NAV: NavItem[][] = [
  [
    { href: "/", label: "Overview", icon: LayoutDashboard, hint: "Status, recent runs and model health" },
    { href: "/mission", label: "Mission Control", icon: Radar, hint: "Run and watch a mission" },
  ],
  [
    { href: "/orbital", label: "Orbital Mechanics", icon: Orbit, hint: "Propagation, elements and frames" },
    { href: "/rendezvous", label: "Rendezvous Analysis", icon: Waypoints, hint: "Relative motion and closest approach" },
    { href: "/navigation", label: "Navigation & Estimation", icon: ChartSpline, hint: "Truth, measurements and the filter" },
    { href: "/guidance", label: "Guidance Systems", icon: Gauge, hint: "Control laws and comparison" },
    { href: "/docking", label: "Docking Simulator", icon: Combine, hint: "Final approach and contact checks" },
  ],
  [
    { href: "/scenarios", label: "Scenario Builder", icon: SlidersHorizontal, hint: "Create and save scenarios" },
    { href: "/results", label: "Mission Results", icon: ListChecks, hint: "Stored runs, replay and comparison" },
    { href: "/reports", label: "Technical Reports", icon: FileText, hint: "PDF and CSV from a stored run" },
  ],
  [
    { href: "/library", label: "Research Library", icon: BookOpen, hint: "Published sources behind the models" },
    { href: "/learn", label: "Documentation", icon: GraduationCap, hint: "The mathematics, step by step" },
    { href: "/settings", label: "Settings", icon: Settings, hint: "Display, units and quality" },
  ],
];

export const ALL_NAV = NAV.flat();
export const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
