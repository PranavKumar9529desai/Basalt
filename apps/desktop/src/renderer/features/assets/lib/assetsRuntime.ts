import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { filterAssets } from "./filterAssets";
import { toPickerCandidate } from "./toPickerCandidate";
import type { AssetFilter, AssetInfo } from "../types";

export interface AssetsRuntimeOptions {
  assets?: AssetInfo[];
  filter?: AssetFilter;
  search?: string;
  fetchAssetsPort?: AssetsFetchPort;
}

export interface AssetsFetchPort {
  fetchAssets(): Promise<AssetInfo[]>;
}

export interface AssetsRuntimeSnapshot {
  readonly filter: AssetFilter;
  readonly search: string;
  readonly loading: boolean;
  readonly totalCount: number;
  readonly filteredCount: number;
}

/**
 * Vault-scoped pure asset-picker controller: filter/search state, picker row
 * projection, and injected asset fetch. React picker UI and endpoint IPC stay
 * behind the lazy `index.ts` entry.
 */
export class AssetsRuntimeController {
  private assets: AssetInfo[];
  private filter: AssetFilter;
  private search: string;
  private loading = false;
  private readonly fetchAssetsPort: AssetsFetchPort | undefined;
  private disposed = false;
  private fetchEpoch = 0;

  constructor(options: AssetsRuntimeOptions = {}) {
    this.assets = options.assets ?? [];
    this.filter = options.filter ?? "all";
    this.search = options.search ?? "";
    this.fetchAssetsPort = options.fetchAssetsPort;
  }

  private get active(): boolean {
    return !this.disposed;
  }

  getAssets(): AssetInfo[] {
    return this.assets;
  }

  setAssets(assets: AssetInfo[]): void {
    if (!this.active) return;
    this.assets = assets;
  }

  getFilter(): AssetFilter {
    return this.filter;
  }

  setFilter(filter: AssetFilter): void {
    if (!this.active) return;
    this.filter = filter;
  }

  getSearch(): string {
    return this.search;
  }

  setSearch(search: string): void {
    if (!this.active) return;
    this.search = search;
  }

  isLoading(): boolean {
    return this.loading;
  }

  getSnapshot(): AssetsRuntimeSnapshot {
    return {
      filter: this.filter,
      search: this.search,
      loading: this.loading,
      totalCount: this.assets.length,
      filteredCount: this.filteredAssets().length,
    };
  }

  filteredAssets(): AssetInfo[] {
    return filterAssets(this.assets, this.filter, this.search);
  }

  pickerCandidates(): PickerCandidate[] {
    return this.filteredAssets().map((asset) => toPickerCandidate(asset));
  }

  async fetchAssets(): Promise<AssetInfo[] | undefined> {
    if (!this.active || !this.fetchAssetsPort) return undefined;
    const epoch = ++this.fetchEpoch;
    this.loading = true;
    try {
      const assets = await this.fetchAssetsPort.fetchAssets();
      if (!this.active || epoch !== this.fetchEpoch) return undefined;
      this.assets = assets;
      return assets;
    } catch (err) {
      if (!this.active || epoch !== this.fetchEpoch) return undefined;
      throw err;
    } finally {
      if (this.active && epoch === this.fetchEpoch) this.loading = false;
    }
  }

  reset(): void {
    if (!this.active) return;
    this.fetchEpoch += 1;
    this.assets = [];
    this.filter = "all";
    this.search = "";
    this.loading = false;
  }

  dispose(): void {
    if (!this.active) return;
    this.disposed = true;
    this.fetchEpoch += 1;
    this.assets = [];
    this.filter = "all";
    this.search = "";
    this.loading = false;
  }
}

export function createAssetsRuntimeController(
  options?: AssetsRuntimeOptions,
): AssetsRuntimeController {
  return new AssetsRuntimeController(options);
}
