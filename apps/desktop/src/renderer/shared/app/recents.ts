import { migrateLegacyVaultPath } from "@workspace/ui";
import {
  collectRecentPath,
  DEFAULT_RECENT_QUOTAS,
  type RecentQuotas,
} from "./recentQuota";

export { DEFAULT_RECENT_QUOTAS };

const RECENT_FILES_MAX = 55;

export interface RecentFilesSnapshot {
  readonly paths: readonly string[];
}

export function pushRecentPath(
  paths: readonly string[],
  path: string,
  quotas: RecentQuotas = DEFAULT_RECENT_QUOTAS,
): string[] {
  return collectRecentPath(paths, path, quotas);
}

export function pruneRecentPaths(
  paths: readonly string[],
  existingPaths: readonly string[],
): string[] {
  const existing = new Set(existingPaths);
  return paths.filter((path) => existing.has(path));
}

/** Plain recent-files LRU owned by the App hub and read on demand by UI. */
export class RecentsModel {
  private current: string[] = [];
  private readonly listeners = new Set<() => void>();

  get paths(): readonly string[] {
    return this.current;
  }

  getPaths(): readonly string[] {
    return this.current;
  }

  getSnapshot(): RecentFilesSnapshot {
    return { paths: this.current };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setRecents(paths: readonly string[]): void {
    this.replace(paths.slice(0, RECENT_FILES_MAX));
  }

  normalizePathsForVault(vaultPath: string): void {
    const paths = this.current.flatMap((path) => {
      const migrated = migrateLegacyVaultPath(vaultPath, path);
      return migrated === null || migrated === "" ? [] : [migrated];
    });
    if (
      paths.length === this.current.length &&
      paths.every((path, index) => path === this.current[index])
    ) {
      return;
    }
    this.replace(paths);
  }

  pushRecent(path: string): void {
    if (this.current[0] === path) return;
    this.replace(pushRecentPath(this.current, path));
  }

  removeRecent(path: string): void {
    if (!this.current.includes(path)) return;
    this.replace(this.current.filter((recent) => recent !== path));
  }

  clearRecents(): void {
    this.replace([]);
  }

  private replace(next: string[]): void {
    if (
      next.length === this.current.length &&
      next.every((path, index) => path === this.current[index])
    ) {
      return;
    }
    this.current = next;
    for (const listener of Array.from(this.listeners)) listener();
  }
}
