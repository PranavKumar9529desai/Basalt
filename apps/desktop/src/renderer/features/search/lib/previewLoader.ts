import { createSeqGuard, isSuperseded } from "@workspace/utils";

import type { FileMatch } from "../types";
import { flattenMatchRows } from "./resultRows";

/** Longest MRU the preview pane keeps in memory. */
const PREVIEW_CACHE_MAX = 50;

/** Search-store slice the preview channel reads and writes. */
export interface PreviewState {
  isSearchOpen: boolean;
  searchResults: FileMatch[];
  searchSelectedIndex: number;
  previewPath: string | null;
  previewText: string | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  previewCache: Record<string, string>;
}

export interface PreviewLoader {
  load: (path: string) => Promise<void>;
  /** Drop an in-flight load (open/close/reset); a still-needed preview retries. */
  invalidate: () => void;
}

/**
 * Preview pane channel for the search modal: one in-flight load at a time,
 * MRU cache, and a settle step that clears loading when no request is behind
 * it. A superseded load re-arms for the selected match when the modal is
 * still open and that match has no preview yet.
 */
export function createPreviewLoader<S extends PreviewState>(
  get: () => S,
  set: (partial: Partial<S> | ((s: S) => Partial<S>)) => void,
  fetchText: (path: string) => Promise<string>,
): PreviewLoader {
  const guard = createSeqGuard();
  /** Newest request; an older completion leaves the pane alone. */
  let active: { seq: number; path: string } | null = null;

  const selectedPath = (s: S): string | null =>
    flattenMatchRows(s.searchResults)[s.searchSelectedIndex]?.file.path ?? null;

  const settleSuperseded = (seq: number): void => {
    if (active?.seq !== seq) return; // a newer load owns the pane
    active = null;
    const s = get();
    if (!s.isSearchOpen) {
      set({ isPreviewLoading: false } as Partial<S>);
      return;
    }
    const wanted = selectedPath(s);
    if (wanted && (s.previewPath !== wanted || s.previewText === null)) {
      void load(wanted);
      return;
    }
    set({ isPreviewLoading: false } as Partial<S>);
  };

  const load = async (path: string): Promise<void> => {
    const seq = guard.next();
    const cached = get().previewCache[path];
    if (cached !== undefined) {
      active = null;
      set({
        previewPath: path,
        previewText: cached,
        isPreviewLoading: false,
        previewError: null,
      } as Partial<S>);
      return;
    }
    active = { seq, path };
    set({ isPreviewLoading: true, previewError: null } as Partial<S>);
    try {
      const text = await fetchText(path);
      if (!guard.isCurrent(seq)) {
        settleSuperseded(seq);
        return;
      }
      if (active?.seq === seq) active = null;
      set((s) => {
        const keys = Object.keys(s.previewCache);
        const nextCache =
          keys.length >= PREVIEW_CACHE_MAX
            ? Object.fromEntries(keys.slice(1).map((k) => [k, s.previewCache[k]]))
            : { ...s.previewCache };
        nextCache[path] = text;
        return {
          previewCache: nextCache,
          previewPath: path,
          previewText: text,
          isPreviewLoading: false,
        } as Partial<S>;
      });
    } catch (err) {
      if (!guard.isCurrent(seq)) {
        settleSuperseded(seq);
        return;
      }
      if (active?.seq === seq) active = null;
      // Current + superseded: settle loading here, no error flash.
      if (isSuperseded(err)) {
        set({ isPreviewLoading: false, previewError: null } as Partial<S>);
        return;
      }
      console.error("[search] preview open_file error:", err);
      set({ isPreviewLoading: false, previewError: "Preview unavailable." } as Partial<S>);
    }
  };

  return {
    load,
    invalidate: () => {
      guard.next();
    },
  };
}
