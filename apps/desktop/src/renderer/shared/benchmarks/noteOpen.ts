/**
 * note-open — the app's headline latency metric: how fast a markdown file
 * loads into the editor. The full path a user feels on every file click:
 * read_file IPC → Rust disk/cache → editor mount → CM setDoc → first painted
 * frame.
 *
 * Uses `benchTrace` (@workspace/benchmarks) for end-to-end Rust/IPC/Browser/OS
 * attribution and writes `note-open-trace.md` after the run finishes.
 */
import {
  benchServices,
  ensureBenchTraceConfigured,
} from "./services";
import { benchTrace } from "@workspace/benchmarks/openTrace";
import type { SurfaceSpec } from "@workspace/benchmarks/spec";
import { frame } from "@workspace/ui/components/benchmarkTiming";
import { editorBenchmarkState } from "@workspace/editor/benchmark-state";
import {
  generateProfileDoc,
  type ContentProfile,
} from "@workspace/editor/fixtures";
import { getMeasureCount } from "@workspace/editor/layout-probe";
import { rebuildStats, resetRebuildStats } from "@workspace/editor/rebuild-stats";
import { getEditorControllerRegistry } from "../../features/editor/runtime";
import { resolveActiveController } from "../actions/activeEditor";

export interface NoteOpenFixture {
  id: string;
  size: number;
  profile: ContentProfile;
  name: string;
  path?: string;
}

type ReadyController = NonNullable<ReturnType<typeof resolveActiveController>>;
type OnDocumentReady = ReadyController["onDocumentReady"];

let repCounter = 0;
let activeTierId: string | null = null;
const sampledTiers = new Set<string>();

function resolveControllerForTab(tabId: string): ReadyController | null {
  return getEditorControllerRegistry()?.get(tabId) ?? resolveActiveController();
}

export async function openAndAwaitReady(
  minLength: number,
  openFn: () => Promise<string>,
): Promise<string> {
  const tabId = await openFn();
  const patched = new Map<
    ReadyController,
    { previous: OnDocumentReady; wrapper: NonNullable<OnDocumentReady> }
  >();

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let unsubRegistry: (() => void) | null = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (unsubRegistry) {
        unsubRegistry();
        unsubRegistry = null;
      }
      for (const [controller, entry] of patched) {
        if (controller.onDocumentReady === entry.wrapper) {
          controller.onDocumentReady = entry.previous;
        }
      }
      patched.clear();
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(tabId);
    };

    const attach = (controller: ReadyController) => {
      if (patched.has(controller)) return;
      const previous = controller.onDocumentReady;
      const wrapper: NonNullable<OnDocumentReady> = (readyPath) => {
        previous?.(readyPath);
        check();
      };
      patched.set(controller, { previous, wrapper });
      controller.onDocumentReady = wrapper;
    };

    const check = (): boolean => {
      if (settled) return true;
      const controller = resolveControllerForTab(tabId);
      if (!controller) return false;
      attach(controller);
      const cached = controller.getCachedDocText(tabId) ?? "";
      if (cached.length >= minLength) {
        finish();
        return true;
      }
      return false;
    };

    if (check()) return;

    unsubRegistry =
      getEditorControllerRegistry()?.subscribe(() => {
        check();
      }) ?? null;

    const timeoutMs = Math.max(10_000, minLength / 256);
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`editor did not load ${minLength}B note in time`));
    }, timeoutMs);

    pollTimer = setInterval(() => {
      check();
    }, 25);
  });
}

export const noteOpenBenchSpec: SurfaceSpec<unknown, NoteOpenFixture> = {
  mount: async (h, fixture) => {
    ensureBenchTraceConfigured();
    // A caller may have pre-enabled the session trace before this surface
    // mounted; that still needs fresh tier/rep counters for this run.
    if (!benchTrace.isEnabled() || benchTrace.getWindows().length === 0) {
      sampledTiers.clear();
      repCounter = 0;
      await benchTrace.setEnabled(true);
    }
    if (!sampledTiers.has(fixture.id)) {
      if (activeTierId) {
        await benchTrace.snapshotOsMetrics(`${activeTierId}:end`).catch(() => {});
      }
      activeTierId = fixture.id;
      sampledTiers.add(fixture.id);
      await benchTrace.snapshotOsMetrics(`${fixture.id}:start`).catch(() => {});
    }
    if (!fixture.path) {
      const content = generateProfileDoc(fixture.profile, fixture.size);
      if (content.length < fixture.size) {
        throw new Error(
          `generated fixture ${fixture.name} shorter than ${fixture.size}B (${content.length}B)`,
        );
      }
      fixture.path = await h.writeFixtureFile(fixture.name, content);
    }

    const controller = resolveActiveController();
    if (fixture.path) controller?.discardDocument(fixture.path);

    const rep = repCounter++;
    const measuresStart = getMeasureCount();
    resetRebuildStats();
    editorBenchmarkState.onTraceMark = (label) => benchTrace.mark(label);
    benchTrace.beginWindow({
      tier: fixture.id,
      phase: "open-cold",
      rep,
    });

    try {
      const targetPath = fixture.path;
      await openAndAwaitReady(fixture.size, () =>
        h.openStored(targetPath, {
          viewType: "markdown",
          title: fixture.name,
        }),
      );
      await frame();
      benchTrace.mark("first-paint");
    } finally {
      editorBenchmarkState.onTraceMark = null;
      await benchTrace.endWindow({
        profile: fixture.profile,
        ranges: rebuildStats.ranges,
        widgets: rebuildStats.widgets,
        eqMisses: rebuildStats.eqMisses,
        toDom: rebuildStats.toDom,
        measures: getMeasureCount() - measuresStart,
      });
    }
    return {};
  },

  unmount: async () => {
    // Tier-end OS metrics are captured on next tier start or run-end.
  },

  tiers: [
    {
      id: "1KB",
      build: async () => ({
        id: "1KB",
        size: 1024,
        profile: "heavy-mixed",
        name: "bench-note-1kb.md",
      }),
    },
    {
      id: "10KB",
      build: async () => ({
        id: "10KB",
        size: 10 * 1024,
        profile: "heavy-mixed",
        name: "bench-note-10kb.md",
      }),
    },
    {
      id: "100KB",
      build: async () => ({
        id: "100KB",
        size: 100 * 1024,
        profile: "heavy-mixed",
        name: "bench-note-100kb.md",
      }),
    },
    {
      id: "100KB-math",
      build: async () => ({
        id: "100KB-math",
        size: 100 * 1024,
        profile: "math-physics-storm",
        name: "bench-note-100kb-math.md",
      }),
    },
    {
      id: "100KB-media",
      build: async () => ({
        id: "100KB-media",
        size: 100 * 1024,
        profile: "asset-media-heavy",
        name: "bench-note-100kb-media.md",
      }),
    },
    {
      id: "100KB-table",
      build: async () => ({
        id: "100KB-table",
        size: 100 * 1024,
        profile: "table-callout-dense",
        name: "bench-note-100kb-table.md",
      }),
    },
    {
      id: "500KB",
      build: async () => ({
        id: "500KB",
        size: 500 * 1024,
        profile: "heavy-mixed",
        name: "bench-note-500kb.md",
      }),
    },
    {
      id: "1MB",
      build: async () => ({
        id: "1MB",
        size: 1024 * 1024,
        profile: "heavy-mixed",
        name: "bench-note-1mb.md",
      }),
    },
  ],

  reps: 20,

  phases: [
    {
      kind: "mount",
      id: "open-cold",
      note: "read IPC + parse + mount + CM setDoc + first paint",
    },
    {
      id: "warm-switch",
      note: "re-open from controller.docs LRU cache + setState + first paint",
      run: async ({ fixture, i }) => {
        if (!fixture.path) return;
        const targetPath = fixture.path;
        resetRebuildStats();
        editorBenchmarkState.onTraceMark = (label) => benchTrace.mark(label);
        benchTrace.beginWindow({
          tier: fixture.id,
          phase: "warm-switch",
          rep: i,
        });
        let tabId = "";
        try {
          tabId = await openAndAwaitReady(fixture.size, () =>
            benchServices.openStored(targetPath, {
              viewType: "markdown",
              title: fixture.name,
            }),
          );
          await frame();
          benchTrace.mark("first-paint");
        } finally {
          editorBenchmarkState.onTraceMark = null;
          await benchTrace.endWindow({
            profile: fixture.profile,
            ranges: rebuildStats.ranges,
            widgets: rebuildStats.widgets,
            eqMisses: rebuildStats.eqMisses,
            toDom: rebuildStats.toDom,
          });
          if (tabId) await benchServices.closeTab(tabId).catch(() => {});
        }
      },
    },
  ],
};
