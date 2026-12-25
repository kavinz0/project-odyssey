/** The research challenge: is the experiment fair, and do the student's conclusions follow from its data? */
import type { Experiment } from "./api";
import { ALGORITHM, fixed } from "./format";
import type { Criterion, Result } from "./missions";
import type { Algorithm } from "./types";

export interface Question {
  id: "cheapest" | "chance" | "noise";
  text: string;
  how: string;
  options: { value: string; label: string }[];
  answer: string;
  /** The figures that decide it. */
  evidence: string;
}

const unique = <T,>(a: T[]) => [...new Set(a)];
export function shape(e: Experiment) {
  const laws = unique(e.plan.map((p) => p.algorithm));
  const seeds = unique(e.plan.map((p) => p.seed));
  const noise = unique(e.plan.map((p) => p.noise_scale)).sort((a, b) => a - b);
  return { laws, seeds, noise, done: e.completed.length >= e.plan.length };
}

export function design(e: Experiment): Criterion[] {
  const s = shape(e);
  const at = (id: string, label: string, n: number, min: number): Criterion => ({ id, label, value: String(n), goal: `At least ${min}`, ok: n >= min });
  return [
    at("laws", "Control laws", s.laws.length, 2),
    at("noise", "Noise levels", s.noise.length, 2),
    { ...at("seeds", "Seeds", s.seeds.length, 3), term: "seed" },
    { id: "done", label: "Flights finished", value: `${e.completed.length} of ${e.plan.length}`, goal: "All", ok: s.done },
  ];
}

export function questions(e: Experiment): Question[] {
  const { laws, noise } = shape(e);
  const low = noise[0];
  const high = noise[noise.length - 1];
  const stat = (a: Algorithm, n: number, key: string) => e.groups.find((g) => g.algorithm === a && g.noise_scale === n)?.stats[key];
  const cost = laws.map((a) => ({ a, s: stat(a, low, "delta_v_mps") })).filter((x) => x.s).sort((x, y) => x.s!.mean - y.s!.mean);
  const loss = laws
    .map((a) => ({ a, d: (stat(a, high, "rms_tracking_error_m")?.mean ?? NaN) - (stat(a, low, "rms_tracking_error_m")?.mean ?? NaN) }))
    .filter((x) => Number.isFinite(x.d))
    .sort((x, y) => y.d - x.d);
  if (cost.length < 2 || loss.length < 2) return [];
  const options = laws.map((a) => ({ value: a, label: ALGORITHM[a] }));
  const gap = cost[1].s!.mean - cost[0].s!.mean;
  const sd = Math.max(cost[0].s!.sd ?? 0, cost[1].s!.sd ?? 0);
  return [
    {
      id: "cheapest",
      text: `Which law used the least Δv at ${low}× noise?`,
      how: "Compare the means of Δv in the table.",
      options,
      answer: cost[0].a,
      evidence: cost.map((c) => `${ALGORITHM[c.a]} ${fixed(c.s!.mean, 2)} m/s`).join(", "),
    },
    {
      id: "chance",
      text: "Is the gap between the two cheapest laws larger than the scatter between seeds?",
      how: "Compare the difference of the two means with the larger of their standard deviations.",
      options: [{ value: "yes", label: "Yes, it is larger" }, { value: "no", label: "No, it could be chance" }],
      answer: gap > sd ? "yes" : "no",
      evidence: `The means differ by ${fixed(gap, 3)} m/s, the larger standard deviation is ${fixed(sd, 3)} m/s`,
    },
    {
      id: "noise",
      text: `Which law lost the most accuracy when the noise rose from ${low}× to ${high}×?`,
      how: "Look at how much the mean tracking error grew.",
      options,
      answer: loss[0].a,
      evidence: loss.map((c) => `${ALGORITHM[c.a]} ${c.d >= 0 ? "+" : ""}${fixed(c.d, 3)} m`).join(", "),
    },
  ];
}

export function judgeResearch(e: Experiment, answers: Record<string, string>): Result {
  const s = shape(e);
  const q = questions(e);
  const right = q.filter((x) => answers[x.id] === x.answer);
  const goals: Criterion[] = [
    ...design(e),
    { id: "conclusions", label: "Conclusions the data supports", value: `${right.length} of ${q.length}`, goal: "All", ok: q.length > 0 && right.length === q.length },
  ];
  const precision: Criterion[] = [
    { id: "seeds5", label: "Seeds", term: "seed", value: String(s.seeds.length), goal: "At least 5", ok: s.seeds.length >= 5 },
    { id: "laws3", label: "Control laws", term: "controlLaw", value: String(s.laws.length), goal: "At least 3", ok: s.laws.length >= 3 },
  ];
  const passed = goals.every((g) => g.ok);
  const wrong = q.filter((x) => !right.includes(x));
  return {
    counted: true,
    passed,
    grade: passed ? ((1 + precision.filter((p) => p.ok).length) as 1 | 2 | 3) : 0,
    goals,
    precision,
    summary: `${e.plan.length} flights with ${s.laws.length} laws, ${s.noise.length} noise levels and ${s.seeds.length} seeds.`,
    advice: passed
      ? "Your conclusions follow from the data. More seeds would make them stronger still."
      : wrong.length
        ? `Look again at: ${wrong.map((w) => w.text).join(" ")}`
        : "Finish the experiment, then answer the questions.",
    score: null,
  };
}
