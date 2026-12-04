/**
 * benchServices — the real `BenchServices` implementation for the desktop
 * app: fixture creation/teardown via vault IPC, tab open/close via
 * useTabsStore, view-type routing via the view registry (viewTypeFor).
 *
 * The ONLY host-touching seam in the benchmark framework; the kernel
 * (packages/benchmarks) stays pure and is unit-tested against fakes of
 * this interface.
 */
import {
  expectSuccess,
  hostCommands,
  queries,
  setIpcTimingListener,
} from "@workspace/platform";
import { extensionOf, isCanvasPath, isMarkdownPath } from "@workspace/ui";
import {
  benchTrace,
  type BenchServices,
  type ProcessMetricSample,
  type RustIpcSpan,
} from "@workspace/benchmarks";
import { collectLeaves, useTabsStore } from "../../features/tabs";
import { workingCopyRegistry } from "@workspace/views";
import { routeEntry } from "../actions/openEntry";

/** View type a bench fixture opens as; bench targets must have an in-app view. */
async function viewTypeFor(path: string): Promise<string> {
  const route = await routeEntry(path, []);
  if (route.kind === "system") {
    throw new Error(`bench target has no in-app view: ${path}`);
  }
  return route.type;
}

// ---- bench pane (Option A driver fix) ------------------------------------
// Bench leaves need a REAL mounted, active tab (LeafPane renders only the
// group's active tab), but opening/clearing tabs in the user's own panes
// steals focus and churns their workspace. Fixture mounts instead happen in
// ONE dedicated bench pane, created on first use and torn down (focus
// restored) when the run finishes.
let benchPaneId: string | null = null;
let originalPane: string | null = null;
function benchPaneAlive(id: string | null): boolean {
  return (
    id !== null &&
    collectLeaves(useTabsStore.getState().root).some((l) => l.id === id)
  );
}

/** Open (or re-activate) the dedicated bench pane. */
async function ensureBenchPane(): Promise<void> {
  const store = useTabsStore.getState();
  if (benchPaneId !== null && benchPaneAlive(benchPaneId)) {
    store.activatePane(benchPaneId);
    return;
  }
  const leaves = collectLeaves(store.root);
  const activeIsLeaf = leaves.some((leaf) => leaf.id === store.activePaneId);
  // Restored workspaces can persist an active pane that no longer exists (or
  // point at a dock). Fall back to the first real leaf so a stale snapshot
  // cannot block the whole suite.
  const anchor = activeIsLeaf ? store.activePaneId : leaves[0]?.id;
  if (!anchor) {
    originalPane = null;
    throw new Error("[benchmarks] workspace has no pane to split the bench pane into");
  }
  if (!activeIsLeaf) store.activatePane(anchor);
  originalPane = anchor;
  // Split with an explicit empty anchor. Cloning the active tab would reopen
  // a user note/canvas/graph whenever a fixture tab closes; the anchor keeps
  // every bench mount isolated from the workspace's own documents.
  const after = store.splitEmptyPane("vertical");
  if (after === null || after === anchor) {
    // Without this guard benchPaneId would alias the user's own pane and
    // disposeBenchPane would close it.
    originalPane = null;
    throw new Error("[benchmarks] no active pane to split the bench pane into");
  }
  benchPaneId = after;
}

/** Tear down the bench pane and restore the user's pre-run focus. */
export function disposeBenchPane(): void {
  const store = useTabsStore.getState();
  if (benchPaneId !== null && benchPaneAlive(benchPaneId)) {
    store.closePane(benchPaneId);
  }
  if (originalPane !== null && benchPaneAlive(originalPane)) {
    store.activatePane(originalPane);
  }
  benchPaneId = null;
  originalPane = null;
}

/** Delete a fixture file leaked by a crashed prior run — create_note rejects
 *  existing names, so a stale `bench-*` would block the next run. */
async function removeStaleFixture(name: string): Promise<void> {
  const clean = name.replace(/\/+$/, "");
  const candidates = [clean];
  const ext = extensionOf(clean);
  if (!name.endsWith("/") && ext !== "base" && ext !== "canvas" && !isMarkdownPath(clean)) {
    candidates.push(`${clean}.md`);
  }
  for (const onDisk of candidates) {
    try {
      await queries.delete_paths({ paths: [onDisk] }).then(expectSuccess);
    } catch {
      // not present (or not a note) — nothing to clean
    }
  }
}
async function createFixtureOnDisk(
  name: string,
  content: string,
): Promise<string> {
  await removeStaleFixture(name);
  if (name.endsWith("/")) {
    const folderName = name.replace(/\/+$/, "");
    await queries.create_folder({ name: folderName, parent: null }).then(expectSuccess);
    return folderName;
  }
  if (extensionOf(name) === "base") {
    const saved = await queries.save_base({ path: name, content }).then(expectSuccess);
    return saved.path;
  }
  // Canvas files are NOT notes: create_note forces the `.md` shell and
  // canonical_md_path whitelists only `.md`/`.excalidraw`. Instant-create
  // an untitled `.canvas` (returns the absolute path) and save_canvas writes
  // the fixture payload (validated as JSON Canvas).
  if (isCanvasPath(name)) {
    const created = await queries
      .create_untitled_canvas({ parent: null })
      .then(expectSuccess);
    await queries
      .save_canvas({ path: created.path, content })
      .then(expectSuccess);
    return created.path;
  }
  const created = await queries
    .create_note({ name, parent: null })
    .then(expectSuccess);
  await queries.save_note({ path: created.path, content }).then(expectSuccess);
  return created.path;
}

export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
    await ensureBenchPane();
    const path = await createFixtureOnDisk(name, content);
    const viewType = await viewTypeFor(path);
    useTabsStore.getState().openTab({
      path,
      title: name,
      viewType,
    });
    return path;
  },

  /** Tier-lifetime fixture file (no tab — search-preview backing store). */
  async writeFixtureFile(name, content) {
    return createFixtureOnDisk(name, content);
  },

  async deleteFixtureTab(path) {
    // Drop dirty debounce timers BEFORE closing the tab or unlinking the file:
    // a pending save firing after deletion would resurrect the fixture.
    workingCopyRegistry.discardPath(path);
    const tab = Object.values(useTabsStore.getState().tabs).find(
      (t) => t.path === path,
    );
    if (tab) {
      useTabsStore.getState().closeTab(tab.id, { force: true });
    }
    await queries.delete_paths({ paths: [path] }).then(expectSuccess);
  },

  async openViewTab(viewType, title) {
    await ensureBenchPane();
    return useTabsStore.getState().openView(viewType, { title });
  },

  /** Open an EXISTING vault file as a tab — no instant-create, no write, so
   *  editor file-open benches can time only read→parse→mount→paint. */
  async openStored(path, opts) {
    await ensureBenchPane();
    const viewType = opts?.viewType ?? (await viewTypeFor(path));
    return useTabsStore.getState().openTab({
      path,
      title: opts?.title,
      viewType,
    });
  },

  async closeTab(tabId) {
    const tab = useTabsStore.getState().tabs[tabId];
    if (tab?.path) {
      // Drop pending unmount flushes before closing so stored fixtures stay untouched.
      workingCopyRegistry.discardPath(tab.path);
    }
    useTabsStore.getState().closeTab(tabId, { force: true });
  },

  async writeReport(fileName, contents) {
    return writeReport(fileName, contents);
  },
};

/** Write a benchmark report markdown file to disk through the core process. */
export async function writeReport(
  fileName: string,
  contents: string,
): Promise<string> {
  return queries
    .write_dev_report({ file_name: fileName, contents })
    .then(expectSuccess);
}

let traceConfigured = false;

/** Wire desktop IPC/Rust/OS adapters into the shared `benchTrace` singleton. */
export function ensureBenchTraceConfigured(): void {
  if (traceConfigured) return;
  traceConfigured = true;
  benchTrace.configureAdapters({
    enableRustTrace: async (enabled) => {
      await queries.bench_trace_enable({ enabled }).then(expectSuccess);
    },
    drainRustSpans: () =>
      queries.bench_trace_drain().then(expectSuccess) as unknown as Promise<
        RustIpcSpan[]
      >,
    sampleProcessMetrics: async () =>
      expectSuccess(
        await hostCommands.get_process_metrics(),
      ) as ProcessMetricSample[],
    setIpcTimingListener,
  });
}

const SURFACE_TRACE_META: Record<string, { fileName: string; title: string }> =
  {
    "note-open": {
      fileName: "note-open-trace.md",
      title: "Note Open — End-to-End Trace",
    },
    canvas: {
      fileName: "canvas-trace.md",
      title: "Canvas — End-to-End Trace",
    },
    drawing: {
      fileName: "drawing-trace.md",
      title: "Drawing — End-to-End Trace",
    },
    graph: {
      fileName: "graph-trace.md",
      title: "Graph — End-to-End Trace",
    },
    bases: {
      fileName: "bases-trace.md",
      title: "Bases — End-to-End Trace",
    },
    "folder-base": {
      fileName: "folder-base-trace.md",
      title: "Virtual Folder View — End-to-End Trace",
    },
  };

/** Flush any surface-specific companion trace report after a benchmark run. */
export async function flushSurfaceTrace(surfaceId: string): Promise<void> {
  const meta = SURFACE_TRACE_META[surfaceId];
  if (!meta || benchTrace.getWindows().length === 0) return;
  await benchTrace.snapshotOsMetrics("run-end").catch(() => {});
  const md = benchTrace.formatReport(meta.title, {
    Surface: surfaceId,
    UserAgent: typeof navigator !== "undefined" ? navigator.userAgent : "node",
  });
  await benchTrace.setEnabled(false).catch(() => {});
  await writeReport(meta.fileName, md).catch(() => {});
}
