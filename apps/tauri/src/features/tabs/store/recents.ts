import { migrateLegacyVaultPath } from "@workspace/ui";
import { create } from "zustand";
import {
  collectRecentPath,
  DEFAULT_RECENT_QUOTAS,
  type RecentQuotas,
} from "../lib/recentQuota";
export { DEFAULT_RECENT_QUOTAS };

/** Bound on the recent-files LRU (ticket T4). */
export const RECENT_FILES_MAX = 55;

const STORAGE_KEY = "basalt.recent-files";

/**
 * Recent-files LRU: newest-first, bounded, localStorage-persisted.
 *
 * Fed from `shared/AppProvider` on active-note change (covers opens, tab
 * switches, history navigation, and pane focus) and pruned against the
 * vault tree so deleted notes drop out.
 */
export interface RecentFilesState {
  paths: string[];
  pushRecent: (path: string) => void;
  pruneRecents: (existingPaths: readonly string[]) => void;
  normalizePathsForVault: (vaultPath: string) => void;
  clearRecents: () => void;
}

/** Quota-balanced LRU step: dedupe + move-to-front with per-type capacity protection. */
export function pushRecentPath(
  paths: readonly string[],
  path: string,
  quotas: RecentQuotas = DEFAULT_RECENT_QUOTAS,
): string[] {
  return collectRecentPath(paths, path, quotas);
}

/** Drop entries whose file is not in `existingPaths` (deleted or moved). */
export function pruneRecentPaths(
  paths: readonly string[],
  existingPaths: readonly string[],
): string[] {
  const existing = new Set(existingPaths);
  return paths.filter((p) => existing.has(p));
}

function loadPaths(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is string => typeof p === "string")
      .slice(0, RECENT_FILES_MAX);
  } catch {
    return [];
  }
}

function persist(paths: readonly string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paths));
  } catch {
    // Storage full or unavailable — recents are best-effort, never fatal.
  }
}

export const useRecentsStore = create<RecentFilesState>()((set) => ({
  normalizePathsForVault: (vaultPath) =>
    set((state) => {
      const paths = state.paths.flatMap((path) => {
        const migrated = migrateLegacyVaultPath(vaultPath, path);
        return migrated === null || migrated === "" ? [] : [migrated];
      });
      if (
        paths.length === state.paths.length &&
        paths.every((path, index) => path === state.paths[index])
      ) {
        return state;
      }
      persist(paths);
      return { paths };
    }),
  paths: loadPaths(),
  pushRecent: (path) =>
    set((s) => {
      const paths = pushRecentPath(s.paths, path);
      persist(paths);
      return { paths };
    }),
  pruneRecents: (existingPaths) =>
    set((s) => {
      const paths = pruneRecentPaths(s.paths, existingPaths);
      if (paths.length === s.paths.length) return s;
      persist(paths);
      return { paths };
    }),
  clearRecents: () =>
    set((s) => {
      if (s.paths.length === 0) return s;
      persist([]);
      return { paths: [] };
    }),
}));
