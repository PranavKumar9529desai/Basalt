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
import { useTabsStore } from "../../features/tabs";
import { resolveLeafType } from "../resolveLeafType";

/** Delete a fixture file leaked by a crashed prior run — create_note rejects
 *  existing names, so a stale `bench-*.md` would block the next run. */
async function removeStaleFixture(name: string): Promise<void> {
  const onDisk = name.endsWith(".md") ? name : `${name}.md`;
  try {
    const abs = await invoke<string>("resolve_path", { path: onDisk });
    await invoke("delete_paths", { paths: [abs] });
  } catch {
    // not present (or not a note) — nothing to clean
  }
}
export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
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
        title: created.name,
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
      title: created.name,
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
    return useTabsStore.getState().openView(leafType, { title });
  },

  async closeTab(tabId) {
    useTabsStore.getState().closeTab(tabId, { force: true });
  },
};