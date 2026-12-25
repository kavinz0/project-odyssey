"use client";
import { Camera, FileDown, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type Report } from "@/lib/api";
import { download, met, runState, slug, when } from "@/lib/format";
import { lastRun } from "@/lib/last-run";
import { Playback } from "@/lib/playback";
import { useRecording } from "@/lib/recording";
import { useSettings } from "@/lib/settings";
import type { RunSummary } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { useBox, Workbench } from "../analysis/workbench";
import { ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { bridge } from "../scene/bridge";
import { Button, cx, Empty, IconButton, Modal, PaneHeader, Segmented, Select } from "../ui/basic";
import { TextField } from "../ui/fields";
import { Player } from "../ui/player";
import { Block } from "./blocks";

const studio = new Playback();
interface Picture {
  src: string;
  caption: string;
}
const MAX_PICTURES = 6;
/** Pixels. Sharp across a printed page, and six pictures stay below the 4.5 MB a hosted API accepts per request. */
const PICTURE_WIDTH = 1600;

/** Picks a moment and a camera, then takes the picture from the running 3D view. */
function PictureDialog({ run, open, onClose, onAdd }: { run: RunSummary; open: boolean; onClose: () => void; onAdd: (p: Picture) => void }) {
  const box = useBox();
  const [caption, setCaption] = useState("");
  const rec = useRecording(open ? run.id : null, studio, (r) => r.run.metrics?.phases?.find((p) => p.phase === 4)?.start ?? 0);
  return (
    <Modal open={open} onClose={onClose} wide title="Add a 3D view" description="Choose the moment and the camera. The picture shows recorded states of this run.">
      <div ref={box} className="relative h-80 border">
        <Viewport source={studio} mode="both" className="h-full w-full">
          <ViewportTools container={box} />
        </Viewport>
      </div>
      <Player playback={studio} className="border-x border-b" />
      {rec.error && <p className="mt-2 text-[#ff9a9f]">{rec.error.message}</p>}
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const src = bridge.capture?.("image/jpeg", PICTURE_WIDTH);
          if (!src) return void toast.error("The 3D view is not ready yet");
          onAdd({ src, caption: caption.trim() || `State at ${met(studio.t)} mission time.` });
          setCaption("");
          onClose();
        }}
      >
        <div className="flex-1">
          <TextField label="Caption" value={caption} onChange={setCaption} maxLength={300} placeholder="Filled with the mission time when left empty" />
        </div>
        <Button variant="primary" type="submit" disabled={!rec.data}>
          <Camera size={14} aria-hidden /> Add picture
        </Button>
      </form>
    </Modal>
  );
}

export function ReportsPage() {
  const router = useRouter();
  const wanted = useSearchParams().get("run");
  const runs = useApi("runs", api.runs);
  const model = useApi("model", api.model, 1e9);
  const format = useSettings((s) => s.exportFormat);
  const setSettings = useSettings((s) => s.set);
  const list = (runs.data ?? []).filter((r) => r.t > 0);
  const last = lastRun.get();
  const run = list.find((r) => r.id === wanted) ?? list.find((r) => r.id === last) ?? list.find((r) => r.outcome) ?? list[0];
  const [off, setOff] = useState<Set<string>>(new Set());
  const [author, setAuthor] = useState("");
  const [pictures, setPictures] = useState<{ run: string; items: Picture[] }>({ run: "", items: [] });
  const [shooting, setShooting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ key: string; report: Report | null; error: string | null }>({ key: "", report: null, error: null });
  const [here, setHere] = useState("");
  const paper = useRef<HTMLDivElement>(null);

  const images = pictures.run === run?.id ? pictures.items : [];
  const sections = useMemo(() => Object.entries(model.data?.report_sections ?? {}), [model.data]);
  const chosen = useMemo(() => sections.map(([k]) => k).filter((k) => !off.has(k)), [sections, off]);
  const key = run && sections.length ? `${run.id}:${run.t}:${chosen.join()}:${images.map((p) => p.caption + p.src.length).join()}` : "";
  const query = { sections: chosen, author: author.trim(), images };

  useEffect(() => {
    if (!key || !run) return;
    let live = true;
    const wait = setTimeout(() => {
      api.report(run.id, { ...query, author: "" }).then(
        (report) => live && setState({ key, report, error: null }),
        (e: Error) => live && setState((s) => ({ ...s, key, error: e.message })),
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(wait);
    };
    // The key stands for run, sections and pictures. The author only appears in the PDF.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Mark the section that is at the top of the page.
  useEffect(() => {
    const root = paper.current;
    if (!root || !state.report) return;
    const io = new IntersectionObserver(
      (es) => {
        const top = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setHere(top.target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    root.querySelectorAll("section[id]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [state.report]);

  if (runs.data && !run)
    return (
      <div className="flex h-full flex-col">
        <header className="border-b bg-bg-2 px-4 py-2">
          <h1 className="text-md">Reports</h1>
        </header>
        <Empty title="No run to report on yet" action={<Button variant="primary" onClick={() => router.push("/flight")}>Go to Flight</Button>}>
          A report is written from a stored run: its configuration, its recorded history and its results.
        </Empty>
      </div>
    );

  const save = async () => {
    if (!run) return;
    setBusy(true);
    try {
      const blob = await (format === "pdf" ? api.reportPdf(run.id, query) : api.csv(run.id));
      download(blob, `odyssey-${slug(run.name)}.${format}`);
      toast.success(format === "pdf" ? "Report exported" : "Time history exported");
    } catch (e) {
      toast.error("The file could not be made", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const report = state.report && state.key.startsWith(run?.id ?? "-") ? state.report : null;

  const left = (
    <div>
      <PaneHeader title="Sections" />
      <ul className="p-1.5">
        {sections.map(([k, title]) => {
          const present = report?.sections.some((s) => s.id === k);
          const on = !off.has(k);
          return (
            <li key={k} className={cx("flex items-center gap-2 rounded-sm px-2 py-1", here === k && present && "bg-surface-2")}>
              <input
                type="checkbox"
                className="accent-[var(--color-primary)]"
                checked={on}
                aria-label={`Include ${title}`}
                onChange={() =>
                  setOff((o) => {
                    const n = new Set(o);
                    if (!n.delete(k)) n.add(k);
                    return n;
                  })
                }
              />
              <button
                type="button"
                disabled={!present}
                onClick={() => document.getElementById(k)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className={cx("min-w-0 flex-1 truncate text-left", present ? "text-ink-2 hover:text-ink" : "text-ink-3")}
                title={present || !on ? undefined : k === "images" ? "Add a picture to fill this section" : "Nothing to report for this run"}
              >
                {title}
              </button>
              {on && !present && report && <span className="text-sm text-ink-3">Empty</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );

  const right = (
    <div>
      <PaneHeader title="Export" />
      <div className="grid gap-3 p-3">
        <Segmented label="File format" value={format} onChange={(v) => setSettings({ exportFormat: v })} options={[{ value: "pdf", label: "PDF report" }, { value: "csv", label: "CSV data" }]} />
        <p className="text-ink-3">{format === "pdf" ? "The sections shown in the preview, typeset on A4." : "Every recorded state with all columns, one row per step. Sections and pictures do not apply."}</p>
        {format === "pdf" && <TextField label="Author" value={author} onChange={setAuthor} maxLength={120} placeholder="Optional, printed on the first page" />}
        <Button variant="primary" onClick={() => void save()} disabled={!run || busy || (format === "pdf" && !chosen.length)}>
          <FileDown size={14} aria-hidden /> {busy ? "Exporting" : format === "pdf" ? "Export PDF" : "Export CSV"}
        </Button>
      </div>
      <PaneHeader title="3D views" />
      <div className="grid gap-3 p-3">
        {images.length === 0 && <p className="text-ink-3">Pictures from the replay appear in the section &quot;3D views&quot;.</p>}
        {images.map((p, i) => (
          <figure key={i} className="flex gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.src} alt="" className="h-14 w-24 shrink-0 border object-cover" />
            <figcaption className="line-clamp-3 min-w-0 flex-1 text-sm text-ink-2">{p.caption}</figcaption>
            <IconButton icon={Trash2} label="Remove picture" onClick={() => setPictures({ run: run!.id, items: images.filter((_, j) => j !== i) })} />
          </figure>
        ))}
        <Button disabled={!run || images.length >= MAX_PICTURES} onClick={() => setShooting(true)}>
          <Camera size={14} aria-hidden /> Add a 3D view
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <Workbench
        id="reports"
        title="Reports"
        timeline={false}
        open
        left={{ title: "Sections", short: "Sections", body: left, size: 270 }}
        right={{ title: "Export and pictures", short: "Export", body: right, size: 300 }}
        bar={
          run && (
            <Select
              label="Run"
              className="w-72! max-w-full"
              value={run.id}
              options={list.slice(0, 60).map((r) => ({ value: r.id, label: r.name, hint: `${runState(r).label}, ${when(r.created)}` }))}
              onChange={(id) => router.replace(`/lab/reports?run=${id}`, { scroll: false })}
            />
          )
        }
      >
        <div ref={paper} className="mx-auto max-w-4xl px-5 py-6 sm:px-10">
          {state.error && state.key === key && (
            <p role="alert" className="mb-4 border border-fail/50 px-3 py-2">
              {state.error}
            </p>
          )}
          {!report ? (
            <div className="grid gap-3">{[...Array(9)].map((_, i) => <div key={i} className={cx("skeleton", i % 4 === 0 ? "h-8 w-1/2" : "h-16")} />)}</div>
          ) : (
            <article aria-label="Report preview" className={cx(state.key !== key && "opacity-60")}>
              <header className="mb-6 border-b border-line-strong pb-4">
                <h2 className="text-xl">{report.title}</h2>
                <p className="mt-1 text-ink-3">
                  {run && runState(run).label}, model {String(report.model_version)}, {author.trim() || "no author given"}
                </p>
              </header>
              {!report.sections.length && <p className="text-ink-2">No section is selected.</p>}
              {report.sections.map((s) => (
                <section key={s.id} id={s.id} className="mb-9 scroll-mt-4">
                  <h2 className="mb-2 text-lg">{s.title}</h2>
                  {s.blocks.map((b, i) => (
                    <Block key={i} block={b} />
                  ))}
                </section>
              ))}
            </article>
          )}
        </div>
      </Workbench>
      {run && (
        <PictureDialog
          run={run}
          open={shooting}
          onClose={() => setShooting(false)}
          onAdd={(p) => setPictures({ run: run.id, items: [...images, p] })}
        />
      )}
    </>
  );
}
