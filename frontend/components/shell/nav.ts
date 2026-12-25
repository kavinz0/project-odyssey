import {
  BookOpen, ChartSpline, Combine, FileText, FlaskConical, Flag, Gauge, GraduationCap, House, ListChecks, Orbit, Radar,
  Satellite, Scale, Settings, ShieldCheck, SlidersHorizontal, Sigma, Waypoints, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}
export interface Place extends NavItem {
  /** For the narrow bar of a phone. */
  short?: string;
  /** Other addresses that belong to this place. */
  also?: string[];
  tabs?: NavItem[];
}

export const ANALYSIS: NavItem[] = [
  { href: "/analysis", label: "Overview", icon: House, hint: "What a flight can tell you, one question at a time" },
  { href: "/analysis/orbital-mechanics", label: "Orbital mechanics", icon: Orbit, hint: "Propagation, orbital elements and frames" },
  { href: "/analysis/relative-motion", label: "Relative motion", icon: Waypoints, hint: "How the two spacecraft move past each other" },
  { href: "/analysis/navigation", label: "Navigation", icon: ChartSpline, hint: "Truth, measurements and the filter" },
  { href: "/analysis/guidance", label: "Guidance", icon: Gauge, hint: "Tracking error, thrust and control laws" },
  { href: "/analysis/docking", label: "Docking", icon: Combine, hint: "Final approach and contact checks" },
  { href: "/analysis/uncertainty", label: "Errors and uncertainty", icon: Sigma, hint: "What the spacecraft believes, and how wrong it is" },
  { href: "/analysis/constraints", label: "Constraints", icon: ShieldCheck, hint: "Every safety limit over the whole flight" },
  { href: "/analysis/experiments", label: "Experimental results", icon: Scale, hint: "Stored comparisons, side by side" },
];

export const LAB: NavItem[] = [
  { href: "/lab", label: "Overview", icon: House, hint: "Start an experiment or continue one" },
  { href: "/lab/scenarios", label: "Scenarios", icon: SlidersHorizontal, hint: "Create and save scenarios" },
  { href: "/lab/experiments", label: "Experiments", icon: FlaskConical, hint: "Repeat a scenario with other laws, seeds and noise" },
  { href: "/lab/results", label: "Results", icon: ListChecks, hint: "Stored runs, replay and comparison" },
  { href: "/lab/reports", label: "Reports", icon: FileText, hint: "PDF and CSV from a stored run" },
  { href: "/lab/model", label: "Model and limits", icon: Scale, hint: "What is simulated, what is left out, and how it is checked" },
  { href: "/lab/learn", label: "Documentation", icon: GraduationCap, hint: "The mathematics, step by step" },
  { href: "/lab/library", label: "Library", icon: BookOpen, hint: "Published sources behind the models" },
];

export const PLACES: Place[] = [
  { href: "/", label: "Mission", icon: Flag, hint: "Choose a mission and see your progress", also: ["/missions"] },
  { href: "/flight", label: "Flight", icon: Radar, hint: "Fly and watch the mission" },
  { href: "/analysis", label: "Analysis", icon: ChartSpline, hint: "Understand what happened", tabs: ANALYSIS },
  { href: "/spacecraft", label: "Spacecraft", icon: Satellite, hint: "Both vehicles, their parts and systems" },
  { href: "/lab", label: "Research Lab", short: "Lab", icon: FlaskConical, hint: "Build experiments and compare results", tabs: LAB },
];
export const SETTINGS: NavItem = { href: "/settings", label: "Settings", icon: Settings, hint: "Display, units and quality" };

const under = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
export const isActive = (path: string, p: Place) => under(path, p.href) || !!p.also?.some((a) => under(path, a));
/** The overview of a place shares its address with the place, so it is active only when nothing below it is open. */
export const isTab = (path: string, tab: NavItem, all: NavItem[]) => (tab.href === all[0].href ? path === tab.href : under(path, tab.href));

/** Everything that search can open. */
export const ALL_NAV: NavItem[] = [
  ...PLACES.map((p) => ({ href: p.href, label: p.label, icon: p.icon, hint: p.hint })),
  ...ANALYSIS.slice(1).map((n) => ({ ...n, label: `Analysis: ${n.label}` })),
  ...LAB.slice(1),
  SETTINGS,
];
