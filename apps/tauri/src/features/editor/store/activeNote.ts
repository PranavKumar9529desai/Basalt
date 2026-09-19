import type { BacklinkEntry } from "../types";
import { create } from "zustand";

export interface ActiveNoteDocStats {
  words: number;
  characters: number;
}

/**
 * Computes word count and character count from document text.
 * Trims whitespace before counting to avoid false positives on empty/padded docs.
 */
export function computeDocStats(text: string): ActiveNoteDocStats {
  const trimmed = text.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  const characters = text.length;
  return { words, characters };
}

/**
 * Minimal active-note state: the open note, its backlinks for the right
 * sidebar, and debounced document metrics for the status bar. Deliberately
 * does NOT sync full content per keystroke.
 */
export interface ActiveNoteStore {
  /** The note (path + name) that the active tab has loaded. */
  activeNote: { path: string; name: string } | null;
  /** Backlinks for the active note — shown in the right sidebar. */
  activeNoteBacklinks: BacklinkEntry[];
  /** Live document statistics (words, characters) for the active note. */
  docStats: ActiveNoteDocStats | null;
  setActiveNote: (note: { path: string; name: string } | null) => void;
  setActiveNoteBacklinks: (entries: BacklinkEntry[]) => void;
  setDocStats: (stats: ActiveNoteDocStats | null) => void;
}

export const useActiveNoteStore = create<ActiveNoteStore>()((set) => ({
  activeNote: null,
  activeNoteBacklinks: [],
  docStats: null,
  setActiveNote: (note) =>
    set((state) => ({
      activeNote: note,
      // Reset stats if note cleared or switched
      docStats: note?.path === state.activeNote?.path ? state.docStats : null,
    })),
  setActiveNoteBacklinks: (entries) => set({ activeNoteBacklinks: entries }),
  setDocStats: (stats) => set({ docStats: stats }),
}));
