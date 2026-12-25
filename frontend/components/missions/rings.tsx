import { cx } from "../ui/basic";

/**
 * State of a mission as the mark of the project: two orbits. Apart while the mission is open, touching once it is passed.
 * `play` runs the movement from one to the other a single time.
 */
export function Rings({ done, size = 28, play, className }: { done: boolean; size?: number; play?: boolean; className?: string }) {
  return (
    <svg width={size * 1.5} height={size} viewBox="0 0 36 24" fill="none" aria-hidden className={cx("shrink-0 overflow-visible", className)}>
      <circle cx="24" cy="12" r="9.5" stroke={done ? "var(--color-target)" : "var(--color-ink-3)"} strokeWidth="1.75" />
      <circle
        cx="24" cy="14.75" r="6.75"
        stroke={done ? "var(--color-chaser)" : "var(--color-ink-3)"}
        strokeWidth="1.75"
        className={play ? "rings-meet" : undefined}
        transform={done ? undefined : "translate(-18.5 1.5) scale(1)"}
      />
      {done && <circle cx="24" cy="21.5" r="2.1" fill="var(--color-ink)" className={play ? "rings-dot" : undefined} />}
    </svg>
  );
}

/** One to three marks for the rating, with the word next to them elsewhere. */
export function GradeDots({ grade, className }: { grade: 0 | 1 | 2 | 3; className?: string }) {
  return (
    <span aria-hidden className={cx("inline-flex items-center gap-1", className)}>
      {[1, 2, 3].map((k) => (
        <span key={k} className={cx("size-1.5 rounded-full", k <= grade ? "bg-target" : "bg-line-strong")} />
      ))}
    </span>
  );
}
