import { migrateLegacyVaultPath } from "@workspace/ui";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import {
  collectRecentPath,
  DEFAULT_RECENT_QUOTAS,
  type RecentQuotas,
} from "./recentQuota";
export { DEFAULT_RECENT_QUOTAS };

/** Bound on the recent-files LRU (ticket T4). */
const RECENT_FILES_MAX = 55;

/**
 * Recent-files LRU: newest-first, bounded, in-memory Zustand store.
 * Persisted atomically into `.basalt/workspace.redb` via workspace snapshot.
 *
 * Fed from `shared/workspaceShellHooks#useRecentsTracking` on active-note change (covers opens, tab
 * switches, history navigation, and pane focus) and pruned against the
 * vault tree so deleted notes drop out.
 */
export interface RecentFilesState {
  paths: string[];
  pushRecent: (path: string) => void;
  removeRecent: (path: string) => void;
  pruneRecents: (existingPaths: readonly string[]) => void;
  normalizePathsForVault: (vaultPath: string) => void;
  clearRecents: () => void;
  setRecents: (paths: string[]) => void;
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

export const useRecentsStore = create<RecentFilesState>()(
  subscribeWithSelector((set) => ({
    paths: [],
    setRecents: (paths) =>
      set({
        paths: paths.slice(0, RECENT_FILES_MAX),
      }),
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
        return { paths };
      }),
    pushRecent: (path) =>
      set((s) =>
        s.paths[0] === path ? s : { paths: pushRecentPath(s.paths, path) },
      ),
    removeRecent: (path) =>
      set((s) => {
        if (!s.paths.includes(path)) return s;
        return { paths: s.paths.filter((recent) => recent !== path) };
      }),
    pruneRecents: (existingPaths) =>
      set((s) => {
        const paths = pruneRecentPaths(s.paths, existingPaths);
        if (paths.length === s.paths.length) return s;
        return { paths };
      }),
    clearRecents: () =>
      set((s) => {
        if (s.paths.length === 0) return s;
        return { paths: [] };
      }),
  })),
);
