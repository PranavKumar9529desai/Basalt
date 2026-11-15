/**
 * benchServices — the real `BenchServices` implementation for the desktop
 * app: fixture creation/teardown via vault IPC, tab open/close via
 * useTabsStore, view-type routing via the view registry (viewTypeFor).
 *
 * The ONLY host-touching seam in the benchmark framework; the kernel
 * (packages/benchmarks) stays pure and is unit-tested against fakes of
 * this interface.
 */
import { invoke } from "@workspace/platform";
import { isCanvasPath, isMarkdownPath } from "@workspace/ui";
import type { BenchServices } from "@workspace/benchmarks";
import { collectLeaves, findLeaf, useTabsStore } from "../../features/tabs";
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
// Fresh-app bootstrap: splitActivePane is a no-op with no active tab, so a
// bench run from an empty editor first seeds a throwaway scratch note to
// split from; its tab is closed right after the split and its file is
// deleted with the pane (never visible to the user's workspace).
let scratchSeed: { tabId: string; path: string } | null = null;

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
  const before = store.activePaneId;
  originalPane = before;
  // splitActivePane no-ops without an active tab (panes.ts) — a fresh app
  // has none, so seed a scratch note the split can clone. Stale seeds from a
  // crashed prior run block create_note (existing name), so clear first.
  const leaf = findLeaf(store.root, store.activePaneId);
  if (leaf?.tabGroup.activeTabId == null) {
    await removeStaleFixture("bench-seed.md");
    const created = await invoke<{ path: string; name: string }>(
      "create_note",
      { name: "bench-seed.md", parent: null },
    );
    await invoke("save_note", { path: created.path, content: "" });
    const viewType = await viewTypeFor(created.path);
    const tabId = useTabsStore.getState().openPinned({
      path: created.path,
      title: "bench-seed",
      viewType,
    });
    scratchSeed = { tabId, path: created.path };
  }
  store.splitActivePane("vertical");
  const after = useTabsStore.getState().activePaneId;
  // The seed was only scaffolding for the split — drop its tab from the
  // USER's pane on success (the bench pane holds the clone) and on the
  // no-op path below, so no tab dangles after a split failure either.
  // disposeBenchPane deletes the seed file regardless.
  if (scratchSeed) {
    useTabsStore.getState().closeTab(scratchSeed.tabId, { force: true });
  }
  if (after === before) {
    // splitActivePane no-ops without an active tab (panes.ts) — without this
    // guard benchPaneId would alias the user's own pane and disposeBenchPane
    // would close it.
    originalPane = null;
    throw new Error("[benchmarks] no active tab to split the bench pane into");
  }
  benchPaneId = after;
}

/** Tear down the bench pane and restore the user's pre-run focus. */
export function disposeBenchPane(): void {
  const seed = scratchSeed;
  scratchSeed = null;
  const store = useTabsStore.getState();
  if (benchPaneId !== null && benchPaneAlive(benchPaneId)) {
    store.closePane(benchPaneId);
  }
  if (originalPane !== null && benchPaneAlive(originalPane)) {
    store.activatePane(originalPane);
  }
  benchPaneId = null;
  originalPane = null;
  if (seed) {
    // The seed's tab already closed with the split; delete its file.
    void invoke<boolean>("delete_paths", { paths: [seed.path] }).catch(
      () => {},
    );
  }
}

/** Delete a fixture file leaked by a crashed prior run — create_note rejects
 *  existing names, so a stale `bench-*` would block the next run. */
async function removeStaleFixture(name: string): Promise<void> {
  const candidates = [name];
  if (!isMarkdownPath(name)) {
    candidates.push(`${name}.md`);
  }
  for (const onDisk of candidates) {
    try {
      await invoke("delete_paths", { paths: [onDisk] });
    } catch {
      // not present (or not a note) — nothing to clean
    }
  }
}
export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
    await ensureBenchPane();
    await removeStaleFixture(name);
    // Canvas files are NOT notes: create_note forces the `.md` shell and
    // canonical_md_path whitelists only `.md`/`.excalidraw`. Instant-create
    // an untitled `.canvas` (returns the absolute path) and save_canvas writes
    // the fixture payload (validated as JSON Canvas).
    if (isCanvasPath(name)) {
      const created = await invoke<{ path: string; name: string }>(
        "create_untitled_canvas",
        { parent: null },
      );
      await invoke("save_canvas", { path: created.path, content });
      const viewType = await viewTypeFor(created.path);
      useTabsStore.getState().openPinned({
        path: created.path,
        title: name, // fixture name in the tab strip, not "Untitled-N"
        viewType,
      });
      return created.path;
    }
    // Notes (incl. `.excalidraw.md` drawing shells): create_note returns the
    // ABSOLUTE path; save_note canonicalizes markdown/drawing paths only.
    const created = await invoke<{ path: string; name: string }>(
      "create_note",
      { name, parent: null },
    );
    await invoke("save_note", { path: created.path, content });
    const viewType = await viewTypeFor(created.path);
    useTabsStore.getState().openPinned({
      path: created.path,
      title: name,
      viewType,
    });
    return created.path;
  },

  /** Tier-lifetime fixture file (no tab — search-preview backing store). */
  async writeFixtureFile(name, content) {
    await removeStaleFixture(name);
    const created = await invoke<{ path: string; name: string }>(
      "create_note",
      { name, parent: null },
    );
    await invoke("save_note", { path: created.path, content });
    return created.path;
  },

  async deleteFixtureTab(path) {
    const tab = Object.values(useTabsStore.getState().tabs).find(
      (t) => t.path === path,
    );
    if (tab) {
      useTabsStore.getState().closeTab(tab.id, { force: true });
    }
    await invoke<boolean>("delete_paths", { paths: [path] });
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
    return useTabsStore.getState().openPinned({
      path,
      title: opts?.title,
      viewType,
    });
  },

  async closeTab(tabId) {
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
  return invoke<string>("write_dev_report", { fileName, contents });
}
