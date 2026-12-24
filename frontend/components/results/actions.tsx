"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { download, slug } from "@/lib/format";
import { lastRun } from "@/lib/last-run";
import { useMission } from "@/lib/mission";
import { forgetRecording } from "@/lib/recording";
import type { RunSummary } from "@/lib/types";
import { refresh } from "@/lib/use-api";
import { Button, Confirm, Modal } from "../ui/basic";
import { TextField } from "../ui/fields";

const failed = (what: string) => (e: Error) => void toast.error(what, { description: e.message });

export async function exportCsv(r: RunSummary) {
  await api.csv(r.id).then((b) => download(b, `odyssey-${slug(r.name)}.csv`), failed("The CSV file could not be made"));
}
/** Everything needed to repeat the run: configuration, operator commands, versions and stored figures. */
export async function exportJson(r: RunSummary) {
  await api.run(r.id).then((d) => {
    const { config, commands, metrics, model_version, seed, outcome, outcome_reasons, events, created } = d;
    download(
      JSON.stringify({ name: d.name, created, model_version, constants_version: d.meta.constants_version, seed, config, commands, outcome, outcome_reasons, metrics, events }, null, 2),
      `odyssey-${slug(r.name)}.json`,
      "application/json",
    );
  }, failed("The configuration could not be exported"));
}

/** Rename and delete dialogs for stored runs. `after` runs once a delete went through. */
export function useRunActions(after?: () => void) {
  const router = useRouter();
  const [rename, setRename] = useState<RunSummary | null>(null);
  const [name, setName] = useState("");
  const [gone, setGone] = useState<RunSummary[]>([]);
  const save = async () => {
    if (!rename || !name.trim()) return;
    await api.renameRun(rename.id, name.trim()).then((r) => {
      forgetRecording(r.id);
      if (useMission.getState().run?.id === r.id) useMission.setState((s) => ({ run: s.run && { ...s.run, name: r.name } }));
      refresh("runs", "overview");
      setRename(null);
    }, failed("The run could not be renamed"));
  };
  const remove = async () => {
    for (const r of gone) {
      const ok = await api.deleteRun(r.id).then(() => true, (e: Error) => (failed(`${r.name} could not be deleted`)(e), false));
      if (!ok) break;
      forgetRecording(r.id);
      if (lastRun.get() === r.id) lastRun.set(null);
      if (useMission.getState().run?.id === r.id) useMission.getState().close();
    }
    refresh("runs", "overview");
    after?.();
  };
  const dialogs: ReactNode = (
    <>
      <Modal open={!!rename} onClose={() => setRename(null)} title="Rename run">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <TextField label="Name" value={name} onChange={setName} maxLength={120} autoFocus error={name.trim() ? undefined : "Enter a name."} />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setRename(null)}>Cancel</Button>
            <Button variant="primary" type="submit" disabled={!name.trim()}>
              Rename
            </Button>
          </div>
        </form>
      </Modal>
      <Confirm
        open={gone.length > 0}
        onClose={() => setGone([])}
        onConfirm={() => void remove()}
        title={gone.length > 1 ? `Delete ${gone.length} runs?` : "Delete this run?"}
        body={`${gone.length > 1 ? "Their" : `"${gone[0]?.name}" and its`} recorded history, events and results are removed. This cannot be undone.`}
        action={gone.length > 1 ? "Delete runs" : "Delete run"}
      />
    </>
  );
  return {
    dialogs,
    askRename: (r: RunSummary) => {
      setName(r.name);
      setRename(r);
    },
    askDelete: (r: RunSummary[]) => setGone(r),
    openInMission: (r: RunSummary) => router.push(`/mission?run=${r.id}`),
  };
}
