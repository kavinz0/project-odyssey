import Link from "next/link";
import { LESSONS } from "@/lib/lessons";

const GROUPS = [...new Set(LESSONS.map((l) => l.group))];

export function LearnPage() {
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 sm:px-8">
        <h1 className="text-xl">Documentation</h1>
        <p className="mt-1 max-w-[72ch] text-ink-2">Ten lessons, in the order a mission needs them. Each has the equations with units, one example worked through with numbers, and something to try. They describe what this simulator does and what it leaves out.</p>
        <div className="mt-7 grid gap-x-12 gap-y-8 md:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g}>
              <h2 className="border-b border-line-strong pb-2 text-md font-medium">{g}</h2>
              <ul>
                {LESSONS.filter((l) => l.group === g).map((l) => (
                  <li key={l.slug} className="border-b">
                    <Link href={`/lab/learn/${l.slug}`} className="group block py-3">
                      <span className="font-medium group-hover:underline">{l.title}</span>
                      <span className="block text-ink-2">{l.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <section className="mt-9 max-w-[72ch]">
          <h2 className="text-md font-medium">Conventions</h2>
          <dl className="mt-2 grid gap-2 text-ink-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <dt className="text-ink-3">Units</dt>
            <dd>SI inside the engine, in charts and in exports: metres, seconds, kilograms, radians. Angles are shown in degrees where noted.</dd>
            <dt className="text-ink-3">Relative axes</dt>
            <dd>x radially outward, y along the direction of flight, z along the orbit normal. The origin is the centre of mass of the target.</dd>
            <dt className="text-ink-3">Quaternions</dt>
            <dd>Scalar part last, turning body axes into inertial axes.</dd>
            <dt className="text-ink-3">Repeatability</dt>
            <dd>The same scenario, seed and model version give the same run, bit for bit on the same machine.</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
