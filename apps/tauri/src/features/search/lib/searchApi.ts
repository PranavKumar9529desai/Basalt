import { invoke } from "@tauri-apps/api/core";
import { basename, stemOf } from "@workspace/ui";

import type { FileMatch, FileResult, SearchContentResult } from "../types";

/** Per-slice sequence guard for stale async responses. */
export interface SeqGuard {
  /** Allocate the next sequence; pair with `isCurrent`. */
  next: () => number;
  /** True when `seq` is the newest allocation. */
  isCurrent: (seq: number) => boolean;
}

/**
 * The search modal runs three independent async channels (search, switcher,
 * preview) that must each drop out-of-order responses — a slower earlier
 * query returning after a newer one would overwrite fresher results (the
 * classic search-as-you-type flicker). Each channel gets its own guard.
 */
export function createSeqGuard(): SeqGuard {
  let latest = 0;
  return {
    next: () => ++latest,
    isCurrent: (seq) => seq === latest,
  };
}

const searchGuard = createSeqGuard();
const switcherGuard = createSeqGuard();
const previewGuard = createSeqGuard();
const dockSearchGuard = createSeqGuard();

export const nextSearchSeq = searchGuard.next;
export const isSearchSeqCurrent = searchGuard.isCurrent;
export const nextSwitcherSeq = switcherGuard.next;
export const isSwitcherSeqCurrent = switcherGuard.isCurrent;
export const nextPreviewSeq = previewGuard.next;
export const isPreviewSeqCurrent = previewGuard.isCurrent;
export const nextDockSearchSeq = dockSearchGuard.next;
export const isDockSearchSeqCurrent = dockSearchGuard.isCurrent;

/** Number of line matches in the bounded result window shown in the modal. */
export const countMatches = (results: FileMatch[]): number =>
  results.reduce((n, f) => n + f.matches.length, 0);

/** Offer the "Create new note" row whenever the query names no existing file. */
export const canCreateSwitcher = (
  query: string,
  results: FileResult[],
): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return !results.some((r) => {
    const raw = basename(r.path);
    return stemOf(r.path).toLowerCase() === q || raw.toLowerCase() === q;
  });
};

/** Full-text tantivy search for the search modal. */
export const searchContent = (
  query: string,
  limit: number,
): Promise<SearchContentResult> =>
  invoke<SearchContentResult>("search_content", { query, limit });

/** Nucleo fuzzy file search for the quick switcher. */
export const searchFiles = (
  query: string,
  limit: number,
): Promise<FileResult[]> =>
  invoke<FileResult[]>("search_files", { query, limit });

/** Read a file's text for the search preview pane. */
export const openFileForPreview = (path: string): Promise<string> =>
  invoke<string>("open_note", { path });
