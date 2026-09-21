/**
 * note-open — the app's headline latency metric: how fast a markdown file
 * loads into the editor. The full path a user feels on every file click:
 * read_document IPC → Rust parse → editor mount → CM setDoc → first painted
 * frame.
 *
 * WHY its own surface (not search.open-cold): the search surface creates the
 * fixture file INSIDE the timed window, so its open-cold row folds in the
 * vault write; the editor-typing surface is CM-only (no IPC, no parse, no
 * mount). note-open materializes each tier's file ONCE (tier-lifetime via
 * writeFixtureFile) and then times only the open — the honest number.
 *
 * Lives in shared/ because it wires features/editor + features/tabs together
 * (the active-editor authority is shared/activeEditor.ts), same as the
 * editor-typing body. Tiers are real-note sizes (KBs); 1MB notes were
 * pathological and pinned the suite — see docs/performance-baseline.md.
 *
 * Target: open-cold paint p95 < 150ms (Obsidian-class; recorded in
 * docs/performance-baseline.md).
 *
 * Stage decomposition: each mount rep drains the per-stage marks the
 * controller + preview walk push into packages/editor's noteOpenTrace (read
 * IPC → EditorState.create → setState → ready) into an in-memory row list.
 * The rows are written to note-open-trace.md by the app-layer runner AFTER
 * the surface finishes (devBenchmarks.ts runEntry) — never inside the timed
 * window, so the trace write's IPC cannot inflate the measured open.
 */
import { invoke } from "@tauri-apps/api/core";
import {
  formatRenderWindow,
  renderMeasure,
  type SurfaceSpec,
} from "@workspace/benchmarks";
import { generateMarkdownDoc } from "@workspace/editor/editor-benchmark";
import { noteOpenTrace } from "@workspace/editor/note-open-trace";
import { resolveActiveController } from "../activeEditor";

export interface NoteOpenFixture {
  size: number;
  name: string;
  path?: string;
}

// Per-rep stage rows accumulate here while the run measures. The mark drain
// is synchronous and free; only the file write is deferred out of the window.
const traceRows: string[] = [];
let traceRep = 0;
// The previous rep's fixture tab id, so its cached editor state can be
// dropped (see mount) — the controller cache survives the rep-close and
// would otherwise turn every rep after the first into a warm open.
let prevTabId: string | undefined;
// Main-thread contention probe: ms until a 0ms timer can run after the open
// dispatch. When the read window is React-commit/GC starved (not IPC-bound),
// this lands at ~the same time that showTab-start marks while
// readFile+wasm is still pending — quantifying how much of the window is the
// thread being busy, not the read itself.
let lastStarveMs: number | null = null;
function appendRepRow(reactSummary: string) {
  const marks = noteOpenTrace.drain();
  if (marks.length === 0) return;
  const base = marks[0].t;
  const starve =
    lastStarveMs === null
      ? ""
      : ` — starve-to-idle +${lastStarveMs.toFixed(0)}`;
  const react = reactSummary ? ` — ${reactSummary}` : "";
  traceRows.push(
    `| rep ${traceRep} | ${marks
      .map((m) => `${m.label} +${(m.t - base).toFixed(1)}`)
      .join(" — ")}${starve}${react} |`,
  );
  traceRep += 1;
}

/** Write the accumulated stage decomposition (run-end only; best-effort).
 *  Called by shared/commands/devBenchmarks.ts after the surface finishes. */
export async function writeNoteOpenTraceReport(): Promise<void> {
  if (traceRows.length === 0) return;
  const md = [
    "# Note open — stage decomposition",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    "- rows are cumulative ms from each rep's mount-start",
    "",
    "| rep | stages (cumulative ms) |",
    "|---|---|",
    ...traceRows,
    "",
  ].join("\n");
  await invoke("write_dev_report", {
    fileName: "note-open-trace.md",
    contents: md,
  }).catch(() => {});
}

export const noteOpenBenchSpec: SurfaceSpec<unknown, NoteOpenFixture> = {
  mount: async (h, fixture) => {
    noteOpenTrace.enable();
    noteOpenTrace.reset();
    noteOpenTrace.mark("mount-start");
    // Materialize the file once per tier (rep 0, a warmup rep): the write is
    // tier-lifetime (kernel never deletes between reps) so every measured rep
    // cold-opens the same EXISTING file — write cost stays out of the window.
    if (!fixture.path) {
      fixture.path = await h.writeFixtureFile(
        fixture.name,
        generateMarkdownDoc(fixture.size),
      );
    }
    // Closing the fixture tab between reps does NOT prune the editor
    // controller's per-tab state cache — the same file would reopen from
    // cache (a ~10ms setState, no read/parse), silently measuring a warm
    // open. Drop the previous rep's cached state so this rep really reads
    // the file; the poll below keys on the cache refilling for THIS tab,
    // which only a cold open (read → create → setState) does.
    const controller = resolveActiveController();
    if (prevTabId) controller?.discardCachedState(prevTabId);
    // Bracket the timed open with a render-commit window: every <Profiler>
    // record that lands between dispatch and ready is attributed per region
    // (RenderProbe siblings in Shell) and suffixed to the rep's trace row.
    renderMeasure.begin();
    const tabId = await h.openStored(fixture.path, {
      leafType: "markdown",
      title: fixture.name,
    });
    prevTabId = tabId;
    // Fire as soon as the main thread frees after the open dispatch; the
    // measured gap is pure contention (React commit / GC under 25k load).
    const starveStart = performance.now();
    setTimeout(() => {
      lastStarveMs = performance.now() - starveStart;
    }, 0);
    await new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const controller = resolveActiveController();
      const prevOnReady = controller?.onDocumentReady;

      const finish = () => {
        if (timer) clearTimeout(timer);
        if (controller) controller.onDocumentReady = prevOnReady;
        const react = renderMeasure.end();
        appendRepRow(react ? formatRenderWindow(react) : "");
        resolve();
      };

      const check = () => {
        const cached = resolveActiveController()?.getCachedDocText(tabId) ?? "";
        if (cached.length >= fixture.size) {
          finish();
          return true;
        }
        return false;
      };

      if (check()) return;

      const timeoutMs = Math.max(10_000, fixture.size / 256);
      timer = setTimeout(() => {
        if (controller) controller.onDocumentReady = prevOnReady;
        reject(new Error(`editor did not load ${fixture.size}B note in time`));
      }, timeoutMs);

      if (controller) {
        controller.onDocumentReady = () => {
          prevOnReady?.();
          check();
        };
      }
    });
    return {};
  },

  unmount: async () => {
    // Kernel closes the fixture tab; the file (a writeFixtureFile resource)
    // is deleted once per tier.
  },

  tiers: [
    {
      id: "1KB",
      build: async () => ({ size: 1024, name: "bench-note-1kb.md" }),
    },
    {
      id: "10KB",
      build: async () => ({ size: 10 * 1024, name: "bench-note-10kb.md" }),
    },
    {
      id: "100KB",
      build: async () => ({ size: 100 * 1024, name: "bench-note-100kb.md" }),
    },
  ],

  // 20 measured reps (n=20) so p95 isn't the max sample (`ceil(.95n)-1 ==
  // n-1` at n≤20). 1-sec-open × 20 ≈ 40s for the 100KB tier; fine against the
  // headline metric. Dev smoke still runs 2 via the runner's `reps` option.
  reps: 20,

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "read IPC + parse + mount + CM setDoc + first paint",
    },
  ],
};
