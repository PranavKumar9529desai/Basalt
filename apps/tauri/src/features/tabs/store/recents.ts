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

const LEGACY_STORAGE_KEY = "basalt.recent-files";

let persistHandler: ((paths: string[]) => void) | null = null;

export function setRecentsPersistHandler(handler: ((paths: string[]) => void) | null): void {
  persistHandler = handler;
}

function persist(paths: readonly string[]): void {
  persistHandler?.([...paths]);
}

/**
 * Recent-files LRU: newest-first, bounded, in-memory Zustand store.
 * Persisted atomically into `.basalt/workspace.redb` via workspace snapshot.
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

function loadLegacyLocalStoragePaths(): string[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const paths = parsed
      .filter((p): p is string => typeof p === "string")
      .slice(0, RECENT_FILES_MAX);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    return paths;
  } catch {
    return [];
  }
}

export const useRecentsStore = create<RecentFilesState>()((set) => ({
  paths: loadLegacyLocalStoragePaths(),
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
      persist(paths);
      return { paths };
    }),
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
