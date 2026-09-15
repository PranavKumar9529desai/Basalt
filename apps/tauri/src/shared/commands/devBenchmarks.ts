/**
 * devBenchmarks — typing-latency benchmarks + main-thread watchdog
 * (ADR-019/020 gate). Registered in dev builds AND in production builds
 * made with `VITE_BENCH=1` (the "prod-benchmark bin" — benchmarks must be
 * measurable on the real release binary, where dev-mode numbers are
 * inflated by Vite HMR + unminified React). ADR-038 §3: split out of
 * shared/editorCommands.
 */
import { invoke } from "@tauri-apps/api/core";
import {
  formatBenchmarkReport as formatBenchDriverReport,
  formatBenchmarkSummary,
  getBenchmarks,
  runSurface,
  type BenchmarkEntry,
  type BenchmarkSection,
} from "@workspace/benchmarks";
import { benchServices } from "../benchmarks/services";
import { commandService } from "@workspace/commands";
import {
  formatBenchmarkReport as formatEditorBenchmarkReport,
  runIsolationBenchmark,
  runTypingBenchmark,
  type BenchmarkReportRow,
} from "@workspace/editor/editor-benchmark";
import {
  formatWatchdogReport,
  getWatchdogStats,
  startWatchdog,
  stopWatchdog,
} from "@workspace/editor/watchdog";
import { resolveActiveController } from "../activeEditor";
import { getActiveView } from "./editorCommands";

let watchdogActive = false;
if (import.meta.env.DEV || __VITE_BENCH__) {

  const report = async (
    fileName: string,
    title: string,
    rows: BenchmarkReportRow[],
  ) => {
    console.table(rows);
    const md = formatEditorBenchmarkReport(title, rows);
    try {
      const path = await invoke<string>("write_dev_report", {
        fileName,
        contents: md,
      });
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

  commandService.registerCommand("dev:watchdog-report", async () => {
    const s = getWatchdogStats();
    const md = formatWatchdogReport(s);
    try {
      const path = await invoke<string>("write_dev_report", {
        fileName: "watchdog-report.md",
        contents: md,
      });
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
  const writeBenchReport = async (fileName: string, md: string) => {
    const path = await invoke<string>("write_dev_report", {
      fileName,
      contents: md,
    });
    resolveActiveController()?.io.setStatus(`Benchmark written to ${path}`);
  };

  const runEntry = async (
    e: BenchmarkEntry,
    writeFile: boolean,
  ): Promise<BenchmarkSection> => {
    try {
      const run = await runSurface(e, benchServices);
      if (writeFile) {
        await writeBenchReport(
          `bench-${e.id}.md`,
          formatBenchDriverReport(e.name, run.rows, run.notes),
        );
      }
      return { id: e.id, name: e.name, rows: run.rows, notes: run.notes };
    } catch (err) {
      // runSurface catches phase/tier failures; this is the top-level
      // escape hatch (load/validate/catastrophic).
      console.error(`[benchmarks] ${e.id} run failed:`, err);
      return {
        id: e.id,
        name: e.name,
        rows: [
          {
            phase: "ERROR",
            n: 0,
            meanMs: 0,
            p50Ms: 0,
            p95Ms: 0,
            maxMs: 0,
            note: err instanceof Error ? err.message : String(err),
          },
        ],
        notes: [],
      };
    }
  };

  for (const e of getBenchmarks()) {
    commandService.registerCommand(`dev:bench:${e.id}`, () => {
      void runEntry(e, true);
    });
  }

  commandService.registerCommand("dev:bench:all", () => {
    void (async () => {
      const sections: BenchmarkSection[] = [];
      for (const e of getBenchmarks()) {
        sections.push(await runEntry(e, true));
      }
      await writeBenchReport(
        "benchmarks-summary.md",
        formatBenchmarkSummary(sections),
      );
    })();
  });
}
