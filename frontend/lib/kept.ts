import { useApp } from "./app-store";

/** How long the server keeps flights. A public site deletes old ones, a local installation keeps them all. */
export function useKept() {
  const days = useApp((s) => s.health?.keep_days ?? null);
  return {
    note: days && `Flights are deleted ${days} ${days === 1 ? "day" : "days"} after launch.`,
    deleted: (at: string) => days !== null && Date.now() - Date.parse(at) > days * 86_400_000,
  };
}
