/**
 * Boot-safe runtime entry (ADR-0150): pure asset filter/picker controller and
 * activation. React picker UI and endpoint IPC stay behind the lazy
 * `index.ts` entry.
 */
import {
  createAssetsRuntimeController,
  type AssetsRuntimeController,
  type AssetsRuntimeOptions,
  type AssetsRuntimeSnapshot,
} from "./lib/assetsRuntime";
import type { AssetFilter, AssetInfo } from "./types";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";

export type {
  AssetsFetchPort,
  AssetsRuntimeController,
  AssetsRuntimeOptions,
  AssetsRuntimeSnapshot,
} from "./lib/assetsRuntime";

export interface AssetsRuntimeActivation {
  readonly id: "assets";
  readonly name: "assets";
  readonly controller: AssetsRuntimeController;
  getSnapshot(): AssetsRuntimeSnapshot;
  setAssets(assets: AssetInfo[]): void;
  setFilter(filter: AssetFilter): void;
  setSearch(search: string): void;
  filteredAssets(): AssetInfo[];
  pickerCandidates(): PickerCandidate[];
  fetchAssets(): Promise<AssetInfo[] | undefined>;
  reset(): void;
  dispose(): void;
}

export interface AssetsRuntimeDescriptor {
  readonly id: "assets";
  readonly name: "assets";
  activate(options?: AssetsRuntimeOptions): AssetsRuntimeActivation;
}

export function activateAssetsRuntime(
  options?: AssetsRuntimeOptions,
): AssetsRuntimeActivation {
  const controller = createAssetsRuntimeController(options);
  return {
    id: "assets",
    name: "assets",
    controller,
    getSnapshot: () => controller.getSnapshot(),
    setAssets: (assets) => controller.setAssets(assets),
    setFilter: (filter) => controller.setFilter(filter),
    setSearch: (search) => controller.setSearch(search),
    filteredAssets: () => controller.filteredAssets(),
    pickerCandidates: () => controller.pickerCandidates(),
    fetchAssets: () => controller.fetchAssets(),
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const assetsRuntimeDescriptor: AssetsRuntimeDescriptor = Object.freeze({
  id: "assets",
  name: "assets",
  activate: activateAssetsRuntime,
});
