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

export const benchServices: BenchServices = {
  async openFixtureTab(name, content) {
    const created = await invoke<{ rel_path: string; name: string }>(
      "create_note",
      { name, parent: null },
    );
    await invoke("save_note", { path: created.rel_path, content });
    const leafType = await resolveLeafType(created.rel_path);
    useTabsStore.getState().openPinned({
      path: created.rel_path,
      title: created.name,
      leafType,
    });
    return created.rel_path;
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