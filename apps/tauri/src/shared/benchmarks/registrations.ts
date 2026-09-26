/**
 * Frontend benchmark entries — the app-layer wiring point (mirrors
 * app-shell/registrations.ts for views): each measurable leaf surface
 * registers a lazy entry here; shared/commands/devBenchmarks.ts turns them
 * into `dev:bench:<id>` + `dev:bench:all` palette commands via the kernel.
 *
 * WHY here and not in the feature: registration is cross-feature
 * orchestration; features own the spec implementation but never import
 * shared/ — so shared imports the features, like every other cross-feature
 * wire. Entries are lazy (`load()` dynamically imports the feature's spec),
 * keeping plain prod bundles free of benchmark code.
 */
import { registerBenchmark } from "@workspace/benchmarks";

registerBenchmark({
  id: "search",
  name: "Search modal",
  load: async () => {
    // Dynamic import: spec bodies stay out of plain prod bundles — the
    // chunk is only emitted as a lazy split and never fetched unless a
    // bench command runs (commands themselves are DEV/__VITE_BENCH__ gated).
    const { searchBenchSpec } =
      await import("../../features/search/lib/benchmark");
    return searchBenchSpec;
  },
});

registerBenchmark({
  id: "editor-typing",
  name: "Editor typing",
  load: async () => {
    const { runTypingBenchmark } =
      await import("@workspace/editor/editor-benchmark");
    const { getActiveView } = await import("../commands/editorCommands");
    return {
      run: async () => {
        const view = getActiveView();
        if (!view) {
          return {
            rows: [],
            notes: ["skipped: no active editor view"],
          };
        }
        return {
          rows: runTypingBenchmark(view).map((r) => ({
            phase: `install-${r.sizeBytes}B`,
            n: r.samples,
            commitP50Ms: r.setDocMs,
            meanMs: r.meanMs,
            p50Ms: r.p50Ms,
            p95Ms: r.p95Ms,
            maxMs: r.maxMs,
          })),
          notes: [
            "synchronous CodeMirror dispatch + extension-group construction (package-owned bench)",
          ],
        };
      },
    };
  },
});

registerBenchmark({
  id: "note-open",
  name: "Note open",
  load: async () => {
    const { noteOpenBenchSpec } = await import("./noteOpen");
    return noteOpenBenchSpec;
  },
});

registerBenchmark({
  id: "graph",
  name: "Graph",
  // The graph has no synthetic fixture — it measures the live vault; with
  // no vault open, open-cold times out and the kernel surfaces an ERROR row
  // instead of crashing `dev:bench:all`.
  load: async () => {
    const { graphBenchSpec } =
      await import("../../features/graph/lib/benchmark");
    return graphBenchSpec;
  },
});

registerBenchmark({
  id: "canvas",
  name: "Canvas",
  load: async () => {
    const { canvasBenchSpec } =
      await import("../../features/canvas/lib/benchmark");
    return canvasBenchSpec;
  },
});

registerBenchmark({
  id: "drawing",
  name: "Drawing",
  load: async () => {
    const { drawingBenchSpec } =
      await import("../../features/drawing/lib/benchmark");
    return drawingBenchSpec;
  },
});

registerBenchmark({
  id: "theme-carousel",
  name: "Theme carousel",
  // Pure UI surface: no vault fixture, but it needs a workspace open — the
  // picker modal is mounted by app-shell/Overlays, so mount fails with a clear
  // note otherwise instead of hanging `dev:bench:all`.
  load: async () => {
    const { themeCarouselBenchSpec } =
      await import("../../features/settings/lib/benchmark");
    return themeCarouselBenchSpec;
  },
});
