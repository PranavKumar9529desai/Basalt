/**
 * devBenchmarks — typing-latency benchmarks + main-thread watchdog
 * (ADR-012/020 gate). Registered in dev builds AND in production builds
 * made with `VITE_BENCH=1` (the "prod-benchmark bin" — benchmarks must be
 * measurable on the real release binary, where dev-mode numbers are
 * inflated by Vite HMR + unminified React). ADR-043 §3: split out of
 * shared/editorCommands.
 */
import {
  BENCHMARK_SNAPSHOT_FILE,
  buildSummarySnapshot,
  formatBenchmarkReport as formatBenchDriverReport,
  formatBenchmarkSummary,
  formatSummarySnapshot,
  type BenchmarkSection,
} from "@workspace/benchmarks/format";
import { getBenchmarks } from "@workspace/benchmarks/registry";
import {
  formatRenderWindow,
  renderMeasure,
  type RenderWindow,
} from "@workspace/benchmarks/renderMeasure";
import type {
  BenchmarkEntry,
  ProgressUpdate,
} from "@workspace/benchmarks/spec";
import type { StatRow } from "@workspace/benchmarks/harness";
import {
  benchServices,
  disposeBenchPane,
  ensureBenchTraceConfigured,
  flushSurfaceTrace,
  writeReport,
} from "../benchmarks/services";
import {
  EDITOR_BENCH_REPORTS,
  runAndWriteIsolationReport,
  runAndWriteLayoutReport,
  runAndWriteTypingReport,
} from "../benchmarks/editorBench";
import { DesktopBenchHost } from "../benchmarks/host";
import {
  commandDeclaration,
  COMMAND_IDS,
  type CommandDeclaration,
} from "@workspace/commands/pure";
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
// status line — a second command mid-run would hijack the shared anchor pane
// and race the report chain. Reject instead.
let benchRunInProgress = false;

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorRow(id: string, error: string): StatRow {
  return {
    tier: id,
    phase: "ERROR",
    n: 0,
    meanMs: 0,
    p50Ms: 0,
    p95Ms: 0,
    maxMs: 0,
    failed: true,
    note: error,
  };
}

export interface BenchSuiteOptions {
  tierFilter?: readonly string[];
  /** Persist each surface's `bench-<id>.md`. */
  writeFile?: boolean;
  /** Persist `benchmarks-summary.md` and `benchmarks-latest.json`. */
  writeSummary?: boolean;
}

export interface BenchSuiteOutcome {
  sections: BenchmarkSection[];
  failed: boolean;
  notes: string[];
  summary: string;
  snapshotJson: string;
}

/**
 * One session for a single surface or the whole suite. The shared kernel owns
 * iteration and error containment; this function owns the app-layer side
 * effects that survive a throwing spec: partial/final disk reports,
 * per-entry trace flushes, and a single suite summary + JSON snapshot.
 */
export async function runBenchSuite(
  entries: readonly BenchmarkEntry[],
  options: BenchSuiteOptions = {},
): Promise<BenchSuiteOutcome> {
  const writeFile = options.writeFile ?? true;
  const writeSummary = options.writeSummary ?? false;
  ensureBenchTraceConfigured();

  const partials = new Map<string, StatRow[]>();
  const writeErrors: string[] = [];
  let reportChain: Promise<void> = Promise.resolve();
  const enqueueReport = (fileName: string, md: string) => {
    reportChain = reportChain
      .then(() => writeReport(fileName, md))
      .then(() => undefined)
      .catch((err: unknown) => {
        writeErrors.push(`${fileName}: ${message(err)}`);
      });
  };

  let currentEntryId: string | null = null;
  let currentTier: string | null = null;
  let currentPhase: string | null = null;
  let progressSeq = 0;
  const emitProgressFile = (
    event: string,
    surface: string | null,
    tier: string | null,
    phase: string | null,
  ) => {
    progressSeq += 1;
    enqueueReport(
      "bench-progress.json",
      JSON.stringify({
        seq: progressSeq,
        event,
        surface,
        tier,
        phase,
        updatedAt: new Date().toISOString(),
      }),
    );
  };
  const host = new DesktopBenchHost({
    onEntryBegin: (entry) => {
      currentEntryId = entry.id;
      currentTier = null;
      currentPhase = null;
      emitProgressFile("surface-start", entry.id, null, null);
      resolveActiveController()?.io.setStatus(`Bench ${entry.name} running…`);
    },
    onEntryFinish: (id) => flushSurfaceTrace(id),
  });
  const onProgress = (update: ProgressUpdate) => {
    if (update.tier !== undefined) currentTier = update.tier;
    if (update.phase !== undefined) currentPhase = update.phase;
    emitProgressFile(
      update.event,
      currentEntryId,
      update.tier ?? currentTier,
      update.phase ?? currentPhase,
    );
    if (update.event !== "phase-end" || !update.row || !currentEntryId) return;
    const id = currentEntryId;
    const rows = partials.get(id) ?? [];
    rows.push(update.row);
    partials.set(id, rows);
    if (!writeFile || EDITOR_BENCH_REPORTS.has(id)) return;
    const entry = entries.find((candidate) => candidate.id === id);
    enqueueReport(
      `bench-${id}.md`,
      formatBenchDriverReport(entry?.name ?? id, [...rows], []),
    );
  };

  emitProgressFile("session-start", entries[0]?.id ?? null, null, null);
  const { BenchmarkSession } = await import("@workspace/benchmarks/session");
  const session = new BenchmarkSession(benchServices, {
    environment: host,
    onProgress,
    reps: import.meta.env.DEV ? 2 : undefined,
    manageTrace: true,
    ...(options.tierFilter ? { tierFilter: options.tierFilter } : {}),
  });

  let sections: BenchmarkSection[] = [];
  let notes: string[] = [];
  let failed = true;
  try {
    const suite = await session.run(entries, benchServices);
    sections = suite.sections;
    notes = [...suite.notes];
    failed = suite.failed;
  } catch (err) {
    notes.push(`session: ${message(err)}`);
  } finally {
    // One pane lifecycle for the whole suite: split on first fixture, close
    // once every surface (or the failing one) has finished.
    disposeBenchPane();
  }

  for (const entry of entries) {
    if (sections.some((section) => section.id === entry.id)) continue;
    const error =
      notes.find((note) => note.startsWith("session:")) ?? "entry did not run";
    sections.push({
      id: entry.id,
      name: entry.name,
      rows: [errorRow(entry.id, error)],
    });
  }
  failed = failed || sections.some((s) => s.rows.some((r) => r.failed));

  if (writeFile) {
    for (const section of sections) {
      // Editor DirectSpecs write their own unified detail + summary rows. A
      // failing one did not reach that writer, so persist its FAILED
      // diagnostic here instead.
      if (
        EDITOR_BENCH_REPORTS.has(section.id) &&
        !section.rows.some((row) => row.failed)
      ) {
        continue;
      }
      const entry = entries.find((candidate) => candidate.id === section.id);
      enqueueReport(
        `bench-${section.id}.md`,
        formatBenchDriverReport(
          entry?.name ?? section.id,
          section.rows,
          section.notes ?? [],
        ),
      );
    }
  }

  // No IPC reads the temp reports dir (`read_file` is vault-scoped), so
  // bottleneck deltas start fresh rather than inventing a core endpoint.
  const snapshot = buildSummarySnapshot(sections);
  const summary = formatBenchmarkSummary(sections, { snapshot });
  const snapshotJson = formatSummarySnapshot(snapshot);
  notes.push(...writeErrors.map((err) => `report write: ${err}`));

  if (writeFile && writeSummary) {
    enqueueReport("benchmarks-summary.md", summary);
    enqueueReport(BENCHMARK_SNAPSHOT_FILE, snapshotJson);
  }
  await reportChain;

  resolveActiveController()?.io.setStatus(
    failed ? "Benchmark run finished with failures" : "Benchmark run complete",
  );
  return { sections, failed, notes, summary, snapshotJson };
}

export function devBenchmarkCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [];
  const reg = (
    id: string,
    action: (...args: unknown[]) => void | Promise<void>,
  ): void => {
    declarations.push(
      commandDeclaration(id as CommandDeclaration["id"], {
        available: () => true,
        action,
      }),
    );
  };

  reg("dev:editor-benchmark", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        resolveActiveController()?.io.setStatus(
          "Deep benchmark starting — this takes a few minutes…",
        );
        const { path } = await runAndWriteTypingReport(view);
        resolveActiveController()?.io.setStatus(
          `Deep benchmark written to ${path}`,
        );
      } catch (err) {
        console.error("[editorCommands] deep benchmark failed:", err);
      }
    })();
  });

  reg("dev:editor-benchmark-layout", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        const { path, measures } = await runAndWriteLayoutReport(view);
        resolveActiveController()?.io.setStatus(
          `Layout probe written to ${path} (measures=${measures})`,
        );
      } catch (err) {
        console.error("[editorCommands] layout probe failed:", err);
      }
    })();
  });

  reg("dev:editor-benchmark-isolation", () => {
    const view = getActiveView();
    if (!view) return;
    void (async () => {
      try {
        const controller = resolveActiveController();
        if (!controller) return;
        const { path } = await runAndWriteIsolationReport(view, controller);
        controller.io.setStatus(`Isolation benchmark written to ${path}`);
      } catch (err) {
        console.error("[editorCommands] isolation benchmark failed:", err);
      }
    })();
  });

  reg("dev:watchdog", () => {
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
  reg("dev:render-report", async () => {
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

  reg("dev:watchdog-report", async () => {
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
      resolveActiveController()?.io.setStatus(
        "Benchmark already running — wait for it to finish",
      );
      return;
    }
    benchRunInProgress = true;
    Promise.resolve()
      .then(fn)
      .catch((err: unknown) => {
        // VITE_BENCH=1 strips console.*, so a last-resort failure is written
        // to disk instead of disappearing with the console.
        void writeReport(
          "benchmarks-summary.md",
          [
            "# Basalt Benchmarks — run failed",
            "",
            `- timestamp: ${new Date().toISOString()}`,
            "",
            `FAILED: ${message(err)}`,
            "",
          ].join("\n"),
        ).catch(() => {});
      })
      .finally(() => {
        benchRunInProgress = false;
      });
  };

  const benchIds = new Set([
    ...COMMAND_IDS.filter(
      (commandId) =>
        commandId.startsWith("dev:bench:") && commandId !== "dev:bench:all",
    ),
    ...getBenchmarks().map((entry) => `dev:bench:${entry.id}`),
  ]);
  for (const id of benchIds) {
    reg(id, () => {
      const entry = getBenchmarks().find((e) => `dev:bench:${e.id}` === id);
      if (entry) guard(() => runBenchSuite([entry], { writeSummary: false }));
    });
  }

  // Developer / console shortcut: run a single surface benchmark without dev:bench:all.
  // writeSummary is on because the packaged runner watches benchmarks-summary.md
  // (the only file written at suite end, not at each phase boundary) as its
  // completion signal.
  (
    window as unknown as {
      runBench?: (id: string, opts?: { tierFilter?: readonly string[] }) => void;
    }
  ).runBench = (id: string, opts?: { tierFilter?: readonly string[] }) => {
    const suite = id === "all" ? getBenchmarks() : getBenchmarks().filter((e) => e.id === id);
    if (suite.length === 0) {
      throw new Error(`Unknown benchmark surface: ${id}`);
    }
    guard(() =>
      runBenchSuite(suite, {
        writeSummary: true,
        ...(opts?.tierFilter ? { tierFilter: opts.tierFilter } : {}),
      }),
    );
  };

  reg("dev:bench:all", () => {
    guard(() => runBenchSuite(getBenchmarks(), { writeSummary: true }));
  });
  return declarations;
}
