/**
 * benchServices — the real `BenchServices` implementation for the desktop
 * app: fixture creation/teardown via vault IPC, tab open/close via
 * useTabsStore, leaf-kind resolution via shared/resolveLeafType.
 *
 * The ONLY Tauri-touching seam in the benchmark framework; the kernel
 * (packages/benchmarks) stays pure and is unit-tested against fakes of
 * this interface.
*/
import { invoke } from "@tauri-apps/api/core";
import type { BenchServices } from "@workspace/benchmarks";
import { collectLeaves, useTabsStore } from "../../features/tabs";
import { resolveLeafType } from "../resolveLeafType";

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
function ensureBenchPane(): void {
  const store = useTabsStore.getState();
  if (benchPaneId !== null && benchPaneAlive(benchPaneId)) {
    store.activatePane(benchPaneId);
    return;
  }
  const before = store.activePaneId;
  originalPane = before;
  store.splitActivePane("vertical");
  const after = useTabsStore.getState().activePaneId;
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
  const onDisk =
    name.endsWith(".md") ||
    name.endsWith(".canvas") ||
    name.endsWith(".excalidraw")
      ? name
      : `${name}.md`;
  try {
    const abs = await invoke<string>("resolve_path", { path: onDisk });
    await invoke("delete_paths", { paths: [abs] });
  } catch {
    // not present (or not a note) — nothing to clean
  }
}
export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
    ensureBenchPane();
    await removeStaleFixture(name);
    // Canvas files are NOT notes: create_note forces the `.md` shell and
    // canonical_md_path whitelists only `.md`/`.excalidraw`. Instant-create
    // an untitled `.canvas` (returns the absolute path) and save_canvas writes
    // the fixture payload (validated as JSON Canvas).
    if (name.endsWith(".canvas")) {
      const created = await invoke<{ path: string; name: string }>(
        "create_untitled_canvas",
        { parent: null },
      );
      await invoke("save_canvas", { path: created.path, content });
      const leafType = await resolveLeafType(created.path);
      useTabsStore.getState().openPinned({
        path: created.path,
        title: name, // fixture name in the tab strip, not "Untitled-N"
        leafType,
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
    const leafType = await resolveLeafType(created.path);
    useTabsStore.getState().openPinned({
      path: created.path,
      title: name,
      leafType,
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

  async openViewTab(leafType, title) {
    ensureBenchPane();
    return useTabsStore.getState().openView(leafType, { title });
  },

  /** Open an EXISTING vault file as a tab — no instant-create, no write, so
   *  editor file-open benches can time only read→parse→mount→paint. */
  async openStored(path, opts) {
    ensureBenchPane();
    const leafType = opts?.leafType ?? (await resolveLeafType(path));
    return useTabsStore.getState().openPinned({
      path,
      title: opts?.title,
      leafType,
    });
  },

  async closeTab(tabId) {
    useTabsStore.getState().closeTab(tabId, { force: true });
  },
};