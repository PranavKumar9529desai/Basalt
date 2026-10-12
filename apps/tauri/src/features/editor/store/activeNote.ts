import type { SelectionStats } from "../lib/selectionStats";
import type { BacklinkEntry } from "../types";
import { create } from "zustand";

/**
 * Minimal active-note state: the open note, its backlinks for the right
 * sidebar, and debounced document + selection metrics for the status bar.
 * Deliberately does NOT sync full content per keystroke.
 */
export interface ActiveNoteStore {
  /** The note (path + name) that the active tab has loaded. */
  activeNote: { path: string; name: string } | null;
  /** Backlinks for the active note — shown in the right sidebar. */
  activeNoteBacklinks: BacklinkEntry[];
  /** Live document statistics (words, characters) for the active note. */
  docStats: SelectionStats | null;
  /** Selection statistics (words, characters) — null while the selection is
   * empty. The status bar prefers this over docStats. */
  selectionStats: SelectionStats | null;
  setActiveNote: (note: { path: string; name: string } | null) => void;
  setActiveNoteBacklinks: (entries: BacklinkEntry[]) => void;
  setDocStats: (stats: SelectionStats | null) => void;
  setSelectionStats: (stats: SelectionStats | null) => void;
}

export const useActiveNoteStore = create<ActiveNoteStore>()((set) => ({
  activeNote: null,
  activeNoteBacklinks: [],
  docStats: null,
  selectionStats: null,
  setActiveNote: (note) =>
    set((state) => ({
      activeNote: note,
      // Reset stats if note cleared or switched
      docStats: note?.path === state.activeNote?.path ? state.docStats : null,
      selectionStats:
        note?.path === state.activeNote?.path ? state.selectionStats : null,
    })),
  setActiveNoteBacklinks: (entries) => set({ activeNoteBacklinks: entries }),
  setDocStats: (stats) => set({ docStats: stats }),
  setSelectionStats: (stats) => set({ selectionStats: stats }),
}));
