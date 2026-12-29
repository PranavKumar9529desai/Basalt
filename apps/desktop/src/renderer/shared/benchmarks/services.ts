import { getLiveEndpoints, getLiveTransport } from "../session/liveEndpoints";
/**
 * benchServices — the real `BenchServices` implementation for the desktop
 * app: fixture creation/teardown via vault IPC, tab open/close via the
 * imperative workspace, view-type routing via the view registry.
 *
 * The ONLY host-touching seam in the benchmark framework; the kernel
 * (packages/benchmarks) stays pure and is unit-tested against fakes of
 * this interface.
 */
import { expectSuccess } from "@workspace/platform";
import { extensionOf, isCanvasPath, isMarkdownPath } from "@workspace/utils/pure";
import {
  benchTrace,
  type ProcessMetricSample,
  type RustIpcSpan,
} from "@workspace/benchmarks/openTrace";
import type { BenchServices } from "@workspace/benchmarks/spec";
import type { Workspace, WorkspaceTabs } from "../../features/workspace";
import { routeEntry } from "../actions/openEntry";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { leafPath, tabsOfLeaf } from "../actions/workspaceLeaves";

/** View type a bench fixture opens as; bench targets must have an in-app view. */
async function viewTypeFor(path: string): Promise<string> {
  const route = await routeEntry(path, []);
  if (route.kind === "system") {
    throw new Error(`bench target has no in-app view: ${path}`);
  }
  return route.type;
}

// ---- bench pane (Option A driver fix) ------------------------------------
// Bench leaves need a REAL mounted, active tab (only the pane's current tab
// mounts), but opening/clearing tabs in the user's own panes steals focus
// and churns their workspace. Fixture mounts instead happen in ONE dedicated
// bench pane, created on first use by splitting the active leaf and torn
// down (focus restored) when the run finishes.
let benchPane: WorkspaceTabs | null = null;
let originalPane: WorkspaceTabs | null = null;

function requireWorkspace(): Workspace {
  const workspace = getAppRuntime()?.workspace;
  if (!workspace) {
    throw new Error("[benchmarks] no live workspace runtime registered");
  }
  return workspace;
}

function paneAlive(workspace: Workspace, pane: WorkspaceTabs | null): boolean {
  return (
    pane !== null &&
    workspace.getAllLeaves().some((leaf) => tabsOfLeaf(leaf) === pane)
  );
}

/** Open (or re-activate) the dedicated bench pane; returns its tab group. */
async function ensureBenchPane(): Promise<WorkspaceTabs> {
  const workspace = requireWorkspace();
  if (paneAlive(workspace, benchPane)) {
    const active = benchPane!.getActiveLeaf() ?? benchPane!.leaves[0];
    if (active) workspace.setActiveLeaf(active, { focus: false });
    return benchPane!;
  }
  const anchorLeaf = workspace.activeLeaf ?? workspace.getAllLeaves()[0];
  if (!anchorLeaf) {
    originalPane = null;
    throw new Error(
      "[benchmarks] workspace has no pane to split the bench pane into",
    );
  }
  originalPane = tabsOfLeaf(anchorLeaf);
  // Split with an explicit empty anchor. Cloning the active tab would reopen
  // a user note/canvas/graph whenever a fixture tab closes; the anchor keeps
  // every bench mount isolated from the workspace's own documents.
  const splitLeaf = workspace.splitLeaf(anchorLeaf, "vertical");
  splitLeaf.setViewState({ type: "empty", state: {} }, { pushHistory: false });
  const created = tabsOfLeaf(splitLeaf);
  if (!created || created === originalPane) {
    // Without this guard benchPane would alias the user's own pane and
    // disposeBenchPane would close it.
    originalPane = null;
    throw new Error("[benchmarks] no active pane to split the bench pane into");
  }
  benchPane = created;
  return created;
}

/** Create a leaf of `viewType` inside the bench pane and make it active. */
function openInBenchPane(
  workspace: Workspace,
  pane: WorkspaceTabs,
  viewType: string,
  state: Record<string, unknown>,
): string {
  const leaf = workspace.getLeaf({ viewType, state, newTab: true });
  if (tabsOfLeaf(leaf) !== pane) workspace.moveLeaf(leaf, pane);
  workspace.revealLeaf(leaf);
  return leaf.id;
}

/** Tear down the bench pane and restore the user's pre-run focus. */
export function disposeBenchPane(): void {
  const workspace = getAppRuntime()?.workspace;
  if (workspace) {
    if (paneAlive(workspace, benchPane)) {
      while (benchPane!.leaves.length > 0) {
        workspace.closeLeaf(benchPane!.leaves[0]!);
      }
    }
    if (paneAlive(workspace, originalPane)) {
      const restore =
        originalPane!.getActiveLeaf() ?? originalPane!.leaves[0] ?? null;
      if (restore) workspace.setActiveLeaf(restore, { focus: false });
    }
  }
  benchPane = null;
  originalPane = null;
}

/** Delete a fixture file leaked by a crashed prior run — create_note rejects
 *  existing names, so a stale `bench-*` would block the next run. */
async function removeStaleFixture(name: string): Promise<void> {
  const clean = name.replace(/\/+$/, "");
  const candidates = [clean];
  const ext = extensionOf(clean);
  if (
    !name.endsWith("/") &&
    ext !== "base" &&
    ext !== "canvas" &&
    !isMarkdownPath(clean)
  ) {
    candidates.push(`${clean}.md`);
  }
  for (const onDisk of candidates) {
    try {
      await getLiveEndpoints().hostCommands.host_trash_paths({ paths: [onDisk] }).then(expectSuccess);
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
    await getLiveEndpoints().queries
      .create_folder({ name: folderName, parent: null })
      .then(expectSuccess);
    return folderName;
  }
  if (extensionOf(name) === "base") {
    const saved = await getLiveEndpoints().queries
      .save_base({ path: name, content })
      .then(expectSuccess);
    return saved.path;
  }
  // Canvas files are NOT notes: create_note forces the `.md` shell and
  // canonical_md_path whitelists only `.md`/`.excalidraw`. Instant-create
  // an untitled `.canvas` (returns the absolute path) and save_canvas writes
  // the fixture payload (validated as JSON Canvas).
  if (isCanvasPath(name)) {
    const created = await getLiveEndpoints().queries
      .create_untitled_canvas({ parent: null })
      .then(expectSuccess);
    await getLiveEndpoints().bytes
      .save_canvas(
        { path: created.path },
        new TextEncoder().encode(content),
      )
      .then(expectSuccess);
    return created.path;
  }
  const created = await getLiveEndpoints().queries
    .create_note({ name, parent: null })
    .then(expectSuccess);
  await getLiveEndpoints().queries.save_note({ path: created.path, content }).then(expectSuccess);
  return created.path;
}

export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
    const workspace = requireWorkspace();
    const pane = await ensureBenchPane();
    const path = await createFixtureOnDisk(name, content);
    const viewType = await viewTypeFor(path);
    openInBenchPane(workspace, pane, viewType, { path, title: name });
    return path;
  },

  /** Tier-lifetime fixture file (no tab — search-preview backing store). */
  async writeFixtureFile(name, content) {
    return createFixtureOnDisk(name, content);
  },

  async deleteFixtureTab(path) {
    // Drop dirty debounce timers BEFORE closing the tab or unlinking the file:
    // a pending save firing after deletion would resurrect the fixture.
    getAppRuntime()?.app.documentAuthority.discardPath(path);
    const workspace = getAppRuntime()?.workspace;
    const leaf = workspace
      ?.getAllLeaves()
      .find((candidate) => leafPath(candidate) === path);
    if (leaf && workspace) workspace.closeLeaf(leaf);
    await getLiveEndpoints().hostCommands.host_trash_paths({ paths: [path] }).then(expectSuccess);
  },

  async openViewTab(viewType, title) {
    const workspace = requireWorkspace();
    const pane = await ensureBenchPane();
    return openInBenchPane(workspace, pane, viewType, { title });
  },

  /** Open an EXISTING vault file as a tab — no instant-create, no write, so
   *  editor file-open benches can time only read→parse→mount→paint. */
  async openStored(path, opts) {
    const workspace = requireWorkspace();
    const pane = await ensureBenchPane();
    const viewType = opts?.viewType ?? (await viewTypeFor(path));
    return openInBenchPane(workspace, pane, viewType, {
      path,
      title: opts?.title,
    });
  },

  async closeTab(tabId) {
    const workspace = getAppRuntime()?.workspace;
    const leaf = workspace?.getLeafById(tabId);
    const path = leaf ? leafPath(leaf) : "";
    if (path) {
      // Drop pending unmount flushes before closing so stored fixtures stay untouched.
      getAppRuntime()?.app.documentAuthority.discardPath(path);
    }
    if (leaf) workspace!.closeLeaf(leaf);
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
  return getLiveEndpoints().queries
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
      await getLiveEndpoints().queries.bench_trace_enable({ enabled }).then(expectSuccess);
    },
    drainRustSpans: () =>
      getLiveEndpoints().queries.bench_trace_drain().then(expectSuccess) as unknown as Promise<
        RustIpcSpan[]
      >,
    sampleProcessMetrics: async () =>
      expectSuccess(
        await getLiveEndpoints().hostCommands.get_process_metrics(),
      ) as ProcessMetricSample[],
    setIpcTimingListener: (listener) =>
      getLiveTransport().setIpcTimingListener(listener),
  });
}

const SURFACE_TRACE_META: Record<string, { fileName: string; title: string }> =
  Object.freeze({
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
  });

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
