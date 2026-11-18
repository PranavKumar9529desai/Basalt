/**
 * devBenchmarks — typing-latency benchmarks + main-thread watchdog
 * (ADR-012/020 gate). Registered in dev builds AND in production builds
 * made with `VITE_BENCH=1` (the "prod-benchmark bin" — benchmarks must be
 * measurable on the real release binary, where dev-mode numbers are
 * inflated by Vite HMR + unminified React). ADR-031 §3: split out of
 * shared/editorCommands.
 */
import {
  formatRenderWindow,
  renderMeasure,
  type RenderWindow,
} from "@workspace/benchmarks";
import {
  formatBenchmarkReport as formatBenchDriverReport,
  formatBenchmarkSummary,
  getBenchmarks,
  runSurface,
  type BenchmarkEntry,
  type BenchmarkSection,
  type ProgressUpdate,
  type StatRow,
} from "@workspace/benchmarks";
import {
  benchServices,
  disposeBenchPane,
  writeReport,
} from "../benchmarks/services";
import { commandService } from "@workspace/commands";
import {
  formatBenchmarkReport as formatEditorBenchmarkReport,
  runDeleteBenchmark,
  runDeleteHoldBenchmark,
  runDeleteHoldIsolationBenchmark,
  runIsolationBenchmark,
  runTypingBenchmark,
  type BenchmarkReportRow,
} from "@workspace/editor/editor-benchmark";
import {
  formatLayoutReport,
  getMeasureCount,
  runLayoutProbe,
  type LayoutProbeOptions,
} from "@workspace/editor/layout-probe";
import {
  formatWatchdogReport,
  getWatchdogStats,
  startWatchdog,
  stopWatchdog,
} from "@workspace/editor/watchdog";
import { resolveActiveController } from "../actions/activeEditor";
import { getActiveView } from "./editorCommandContext";

let watchdogActive = false;
// Re-entrancy latch: the surface suite runs through ONE bench pane and ONE
// status line — a second command mid-run would hijack the run's pane clone
// and race the report chain. Reject instead.
let benchRunInProgress = false;
if (import.meta.env.DEV || __VITE_BENCH__) {
  const report = async (
    fileName: string,
    title: string,
    rows: BenchmarkReportRow[],
  ) => {
    console.table(rows);
    const md = formatEditorBenchmarkReport(title, rows);
    try {
      const path = await writeReport(fileName, md);
      resolveActiveController()?.io.setStatus(`Benchmark written to ${path}`);
    } catch (err) {
      console.error("[editorCommands] report write failed:", err);
      resolveActiveController()?.io.setStatus(
        "Benchmark done; report write failed (see console)",
      );
    }
  };

  commandService.registerCommand("dev:editor-benchmark", () => {
    const view = getActiveView();
    if (!view) return;
    try {
      void report(
        "editor-benchmark.md",
        "Editor typing benchmark — full extension stack",
        runTypingBenchmark(view),
      );
    } catch (err) {
      console.error("[editorCommands] benchmark failed:", err);
    }
  });

  commandService.registerCommand("dev:editor-benchmark-layout", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        // Optional overrides so a scenario can be re-run from CDP without a
        // rebuild: `window.__probeOpts = { sizes: [...], shapes: [...] }`.
        const opts = (
          window as unknown as { __probeOpts?: LayoutProbeOptions }
        ).__probeOpts;
        const rows = await runLayoutProbe(view, opts);
        const md = formatLayoutReport(
          "Editor layout probe — dispatch vs frame, by content shape",
          rows,
        );
        const path = await writeReport("editor-benchmark-layout.md", md);
        resolveActiveController()?.io.setStatus(
          `Layout probe written to ${path} (measures=${getMeasureCount()})`,
        );
      } catch (err) {
        console.error("[editorCommands] layout probe failed:", err);
      }
    })();
  });

  commandService.registerCommand("dev:editor-benchmark-isolation", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        const { createEditorExtensionGroups } =
          await import("@workspace/editor");
        const controller = resolveActiveController();
        if (!controller) return;
        // Fresh groups per run — never share plugin instances with states
        // other than the ones they were built for.
        const g = createEditorExtensionGroups({
          onFetchLinks: controller.io.onFetchLinks,
          onFetchTags: controller.io.onFetchTags,
          onOpenLink: controller.handleOpenLink,
          parseFrontmatter: controller.io.parseFrontmatter,
          runQuery: controller.io.runQuery,
        });
        const full = [
          ...g.base,
          ...g.syntax,
          ...g.input,
          ...g.livePreview,
          ...g.suggestions,
          ...g.links,
          ...g.blockWidgets,
        ];
        const results = runIsolationBenchmark(view, [
          { name: "base", extensions: g.base },
          { name: "+syntax", extensions: [...g.base, ...g.syntax] },
          { name: "+input", extensions: [...g.base, ...g.input] },
          { name: "+live-preview", extensions: [...g.base, ...g.livePreview] },
          { name: "+suggestions", extensions: [...g.base, ...g.suggestions] },
          { name: "+links", extensions: [...g.base, ...g.links] },
          {
            name: "+block-widgets",
            extensions: [...g.base, ...g.blockWidgets],
          },
          { name: "full", extensions: full },
        ]);
        void report(
          "editor-benchmark-isolation.md",
          "Editor typing benchmark — extension isolation",
          results,
        );
      } catch (err) {
        console.error("[editorCommands] isolation benchmark failed:", err);
      }
    })();
  });

  /**
   * Delete (backspace) benchmark — measures per-delete dispatch cost with
   * the full app listener active AND auto-starts the watchdog at 32ms
   * threshold to capture sub-frame jank during the measurement.
   *
   * The 32ms threshold catches 2-frame drops that the default 100ms
   * watchdog misses — important for detecting hold-backspace lag where
   * per-keystroke cost exceeds one frame but not three.
   */
  commandService.registerCommand("dev:editor-delete-benchmark", () => {
    const view = getActiveView();
    if (!view) return;
    try {
      // Auto-start watchdog at 32ms to capture sub-frame jank during deletes.
      // If watchdog is already on, leave it — don't steal user's threshold.
      const watchdogWasActive = watchdogActive;
      if (!watchdogWasActive) {
        startWatchdog(32);
        watchdogActive = true;
        resolveActiveController()?.io.setStatus(
          "Delete benchmark: watchdog started (32ms threshold)",
        );
      }

      const rows: BenchmarkReportRow[] = runDeleteBenchmark(view).map((r) => ({
        sizeBytes: r.sizeBytes,
        samples: r.samples,
        meanMs: r.meanMs,
        p50Ms: r.p50Ms,
        p95Ms: r.p95Ms,
        maxMs: r.maxMs,
        overrunMs: r.overrunMs,
      }));

      // Stop watchdog and write its report alongside the benchmark.
      if (!watchdogWasActive) {
        stopWatchdog();
        watchdogActive = false;
      }
      const watchdogMd = formatWatchdogReport(getWatchdogStats());
      void writeReport("watchdog-report.md", watchdogMd);

      void report(
        "editor-delete-benchmark.md",
        "Editor delete benchmark — backspace with full app listener",
        rows,
      );
    } catch (err) {
      console.error("[editorCommands] delete benchmark failed:", err);
    }
  });

  /**
   * Delete-hold benchmark — async simulation of holding backspace: one
   * single-char delete, then yield a frame so idle callbacks, rAF, and
   * paint interleave (PreviewScheduler rebuildPreview, suggestions delay,
   * selection-changed bus, cursor/scroll paint). The sync delete loop
   * starves all of these by construction, so this is the loop that can go
   * red on the hold-backspace report. Runs the 8-variant isolation on the
   * hold path when extensions resolve (attributes cycle-p95 to a group).
   * Auto-starts the watchdog at 32ms — rAF now fires between yields.
   */
  commandService.registerCommand("dev:editor-delete-hold-benchmark", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        const watchdogWasActive = watchdogActive;
        if (!watchdogWasActive) {
          startWatchdog(32);
          watchdogActive = true;
          resolveActiveController()?.io.setStatus(
            "Delete-hold benchmark: watchdog started (32ms threshold)",
          );
        }

        let rows: BenchmarkReportRow[];
        const controller = resolveActiveController();
        if (controller) {
          const { createEditorExtensionGroups } =
            await import("@workspace/editor");
          const g = createEditorExtensionGroups({
            onFetchLinks: controller.io.onFetchLinks,
            onFetchTags: controller.io.onFetchTags,
            onOpenLink: controller.handleOpenLink,
            parseFrontmatter: controller.io.parseFrontmatter,
            runQuery: controller.io.runQuery,
          });
          const full = [
            ...g.base,
            ...g.syntax,
            ...g.input,
            ...g.livePreview,
            ...g.suggestions,
            ...g.links,
            ...g.blockWidgets,
          ];
          const iso = await runDeleteHoldIsolationBenchmark(view, [
            { name: "base", extensions: g.base },
            { name: "+syntax", extensions: [...g.base, ...g.syntax] },
            { name: "+input", extensions: [...g.base, ...g.input] },
            {
              name: "+live-preview",
              extensions: [...g.base, ...g.livePreview],
            },
            {
              name: "+suggestions",
              extensions: [...g.base, ...g.suggestions],
            },
            { name: "+links", extensions: [...g.base, ...g.links] },
            {
              name: "+block-widgets",
              extensions: [...g.base, ...g.blockWidgets],
            },
            { name: "full", extensions: full },
          ]);
          rows = iso.map((r) => ({
            variant: r.variant,
            error: r.error,
            sizeBytes: r.sizeBytes,
            samples: r.samples,
            meanMs: r.meanMs,
            p50Ms: r.p50Ms,
            p95Ms: r.p95Ms,
            maxMs: r.maxMs,
            cycleMeanMs: r.cycleMeanMs,
            cycleP50Ms: r.cycleP50Ms,
            cycleP95Ms: r.cycleP95Ms,
            cycleMaxMs: r.cycleMaxMs,
            suppressedRebuilds: r.suppressedRebuilds,
          }));
        } else {
          rows = (await runDeleteHoldBenchmark(view)).map((r) => ({
            sizeBytes: r.sizeBytes,
            samples: r.samples,
            meanMs: r.meanMs,
            p50Ms: r.p50Ms,
            p95Ms: r.p95Ms,
            maxMs: r.maxMs,
            cycleMeanMs: r.cycleMeanMs,
            cycleP50Ms: r.cycleP50Ms,
            cycleP95Ms: r.cycleP95Ms,
            cycleMaxMs: r.cycleMaxMs,
            suppressedRebuilds: r.suppressedRebuilds,
          }));
        }

        if (!watchdogWasActive) {
          stopWatchdog();
          watchdogActive = false;
        }
        const watchdogMd = formatWatchdogReport(getWatchdogStats());
        void writeReport("watchdog-report.md", watchdogMd);

        void report(
          "editor-delete-hold-benchmark.md",
          "Editor delete-hold benchmark — backspace with frame yields + isolation",
          rows,
        );
      } catch (err) {
        console.error("[editorCommands] delete-hold benchmark failed:", err);
      }
    })();
  });

  commandService.registerCommand("dev:watchdog", () => {
    if (watchdogActive) {
      stopWatchdog();
      watchdogActive = false;
      resolveActiveController()?.io.setStatus("Watchdog stopped");
    } else {
      startWatchdog(100);
      watchdogActive = true;
      resolveActiveController()?.io.setStatus(
        "Watchdog started (100ms threshold)",
      );
    }
  });

  /**
   * React render attribution for one interaction.
   *
   * Begins a renderMeasure window, waits `ms` while the user performs the
   * action, then reports per-region render cost. Regions come from the
   * `<RenderProbe>` calls already mounted in WorkspaceLayout (chrome,
   * dock-left, panes, dock-right), so the report says which region re-rendered
   * and how long it took — the thing browser counters cannot see.
   *
   * Requires a bench build (`VITE_BENCH=1`): RenderProbe is a passthrough
   * otherwise, and the report will say so instead of printing zeros.
   */
  commandService.registerCommand("dev:render-report", async () => {
    const windowMs = 3000;
    renderMeasure.begin();
    resolveActiveController()?.io.setStatus(
      `Recording React renders for ${windowMs / 1000}s — perform the action now…`,
    );

    await new Promise((resolve) => setTimeout(resolve, windowMs));
    const window: RenderWindow | null = renderMeasure.end();

    const probed = import.meta.env.DEV || __VITE_BENCH__;
    const md = [
      "# React render report — one interaction",
      "",
      `- timestamp: ${new Date().toISOString()}`,
      `- capture window: ${windowMs}ms`,
      `- build probes active: ${probed ? "yes" : "NO (need VITE_BENCH=1)"}`,
      "",
      window && window.samples > 0
        ? [
            `**${formatRenderWindow(window)}**`,
            "",
            "| region | samples | total ms | mean ms |",
            "| --- | --- | --- | --- |",
            ...window.regions.map(
              (r) =>
                `| ${r.id} | ${r.samples} | ${r.totalMs.toFixed(2)} | ${(r.totalMs / Math.max(1, r.samples)).toFixed(2)} |`,
            ),
            "",
            "Regions are disjoint sibling probes, so their totals compose.",
            "A region absent from the table did not render at all.",
          ].join("\n")
        : [
            "No samples captured.",
            "",
            probed
              ? "Probes were active but no region rendered inside the window — the action did not reach the shell."
              : "This build has probes disabled. Run `bun run build:debug:quick:bench` (VITE_BENCH=1) and retry.",
          ].join("\n"),
      "",
    ].join("\n");

    // Timestamped: consecutive captures must not overwrite each other, or a
    // three-run experiment leaves only the last one readable.
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    try {
      const path = await writeReport(`render-report-${stamp}.md`, md);
      resolveActiveController()?.io.setStatus(
        window && window.samples > 0
          ? `Render report (${window.samples} samples) written to ${path}`
          : `Render report written to ${path} — no samples`,
      );
    } catch (err) {
      console.error("[devBenchmarks] render report write failed:", err);
    }
  });

  commandService.registerCommand("dev:watchdog-report", async () => {
    const s = getWatchdogStats();
    const md = formatWatchdogReport(s);
    try {
      const path = await writeReport("watchdog-report.md", md);
      resolveActiveController()?.io.setStatus(
        `Watchdog report written to ${path}`,
      );
    } catch (err) {
      console.error("[editorCommands] watchdog report write failed:", err);
      resolveActiveController()?.io.setStatus(
        "Watchdog report failed (see console)",
      );
    }
  });
  // Registry-driven surface benchmarks: `dev:bench:<id>` per entry +
  // `dev:bench:all`. Entries are registered in ../benchmarks/registrations;
  // each runs through the kernel (packages/benchmarks), which owns the
  // restoration staircase and error containment.
  const guard = (fn: () => void | Promise<unknown>) => {
    if (benchRunInProgress) {
      console.warn("[benchmarks] run already in progress — ignored");
      resolveActiveController()?.io.setStatus(
        "Benchmark already running — wait for it to finish",
      );
      return;
    }
    benchRunInProgress = true;
    Promise.resolve()
      .then(fn)
      .catch((err) => console.error("[benchmarks] run failed:", err))
      .finally(() => {
        benchRunInProgress = false;
      });
  };

  const writeBenchReport = async (fileName: string, md: string) => {
    const path = await writeReport(fileName, md);
    resolveActiveController()?.io.setStatus(`Benchmark written to ${path}`);
  };

  const runEntry = async (
    e: BenchmarkEntry,
    writeFile: boolean,
    // true for `dev:bench:all`: the bench pane persists across entries (one
    // split/close instead of one per surface) and is disposed by the caller.
    persistPane = false,
  ): Promise<BenchmarkSection> => {
    // Partial reports: each completed phase's rows land on disk immediately
    // (serialized through one chain so a late partial can never overwrite a
    // newer final write). A hung or crashed run still leaves the phases it
    // finished; a REJECTING run writes an ERROR report in the catch below.
    const partialRows: StatRow[] = [];
    let reportChain: Promise<void> = Promise.resolve();
    const enqueueReport = (rows: StatRow[], notes: string[]) => {
      reportChain = reportChain
        .then(() =>
          writeBenchReport(
            `bench-${e.id}.md`,
            formatBenchDriverReport(e.name, rows, notes),
          ),
        )
        .catch((err) =>
          console.error(`[benchmarks] ${e.id} report write failed:`, err),
        );
    };
    const emit = (u: ProgressUpdate) => {
      if (u.event === "tier-start") {
        console.log(`[bench:${e.id}] tier ${u.tier} starting`);
        resolveActiveController()?.io.setStatus(
          `Bench ${e.name}: tier ${u.tier}…`,
        );
      } else if (u.event === "rep") {
        console.log(
          `[bench:${e.id}] ${u.tier} · ${u.phase} · rep ${u.rep}/${u.reps}`,
        );
      } else if (u.event === "phase-end" && u.row) {
        partialRows.push(u.row);
        console.log(
          `[bench:${e.id}] ${u.tier} · ${u.phase} done — p95 ${u.row.p95Ms.toFixed(1)}ms`,
        );
        if (writeFile) enqueueReport(partialRows, []);
      }
    };
    const flushTraces = async () => {
      if (e.id === "note-open") {
        const { writeNoteOpenTraceReport } =
          await import("../benchmarks/noteOpen");
        await Promise.resolve(writeNoteOpenTraceReport()).catch((err) =>
          console.error("[benchmarks] note-open trace write failed:", err),
        );
      }
      if (e.id === "graph") {
        const { writeGraphTraceReport } = await import("../../features/graph");
        await Promise.resolve(writeGraphTraceReport()).catch((err) =>
          console.error("[benchmarks] graph trace write failed:", err),
        );
      }
    };
    try {
      // Dev smoke: 2 measured reps keeps iteration fast (prod bench keeps
      // the kernel default 8) — centralized here, not per surface spec.
      const run = await runSurface(e, benchServices, {
        onProgress: emit,
        reps: import.meta.env.DEV ? 2 : undefined,
      });
      if (writeFile) {
        enqueueReport(run.rows, run.notes);
        await reportChain;
      }
      await flushTraces();
      return { id: e.id, name: e.name, rows: run.rows, notes: run.notes };
    } catch (err) {
      // runSurface catches phase/tier failures; this is the top-level
      // escape hatch (load/validate/catastrophic). ALWAYS leave a report
      // behind so a failed run is never silent.
      console.error(`[benchmarks] ${e.id} run failed:`, err);
      const rows: StatRow[] = [
        {
          phase: "ERROR",
          n: 0,
          meanMs: 0,
          p50Ms: 0,
          p95Ms: 0,
          maxMs: 0,
          note: err instanceof Error ? err.message : String(err),
        },
      ];
      if (writeFile) {
        enqueueReport(rows, []);
        await reportChain;
      }
      await flushTraces();
      return { id: e.id, name: e.name, rows, notes: [] };
    } finally {
      if (!persistPane) disposeBenchPane();
    }
  };

  for (const e of getBenchmarks()) {
    commandService.registerCommand(`dev:bench:${e.id}`, () => {
      guard(() => runEntry(e, true));
    });
  }

  // Developer / console shortcut: run a single surface benchmark without dev:bench:all
  (window as unknown as { runBench?: (id: string) => void }).runBench = (
    id: string,
  ) => {
    commandService.execute(`dev:bench:${id}`);
  };

  commandService.registerCommand("dev:bench:all", () => {
    guard(async () => {
      const sections: BenchmarkSection[] = [];
      try {
        for (const e of getBenchmarks()) {
          sections.push(await runEntry(e, true, true));
        }
        await writeBenchReport(
          "benchmarks-summary.md",
          formatBenchmarkSummary(sections),
        );
      } finally {
        // ONE pane lifecycle for the whole all-run (split at start, single
        // close when every surface finished or failed).
        disposeBenchPane();
      }
    });
  });
}
