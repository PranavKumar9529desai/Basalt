import type { SelectionStats } from "../lib/selectionStats";
import type { BacklinkEntry } from "../types";
import type { LightboxImage } from "@workspace/ui/components/lightbox";
import type { EditorView } from "@codemirror/view";
import type { EditorSelection } from "@codemirror/state";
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

/**
 * Table cursor state — updated by the CM6 tableCursorExtension when the
 * cursor enters/leaves/moves within a markdown table. Consumed by the
 * table controls sidebar to enable/disable buttons.
 */
export interface TableCursorStore {
  /** Current table cursor state, or null when cursor is outside a table. */
  tableCursor: { inTable: boolean; row: number; col: number } | null;
  setTableCursor: (
    state: { inTable: boolean; row: number; col: number } | null,
  ) => void;
}

export const useTableCursorStore = create<TableCursorStore>()((set) => ({
  tableCursor: null,
  setTableCursor: (state) => set({ tableCursor: state }),
}));

/**
 * One-way rename signal from chrome (F2 keybinding, ⋮ "Rename note" menu,
 * future rename commands) to the inline title of the note currently open in
 * a given tab.
 */
export interface RenameSignalStore {
  /** Tab whose note should enter rename mode. */
  tabId: string | null;
  /** Monotonic signal counter — the actual "did a new signal happen" bit. */
  seq: number;
  /** Ask the note open in `tabId` to start an inline rename. */
  request: (tabId: string) => void;
}

export const useRenameSignalStore = create<RenameSignalStore>()((set) => ({
  tabId: null,
  seq: 0,
  request: (tabId) => set((s) => ({ tabId, seq: s.seq + 1 })),
}));

export interface LightboxStore {
  isOpen: boolean;
  items: LightboxImage[];
  activeIndex: number;
  sourceRect?: DOMRect;
  savedFocusView?: EditorView | null;
  savedSelection?: EditorSelection | null;
  openLightbox: (
    items: LightboxImage[],
    initialIndex: number,
    sourceRect?: DOMRect,
    savedFocus?: { view: EditorView; selection?: EditorSelection },
  ) => void;
  closeLightbox: () => void;
  setActiveIndex: (index: number) => void;
}

export const useLightboxStore = create<LightboxStore>()((set, get) => ({
  isOpen: false,
  items: [],
  activeIndex: 0,
  sourceRect: undefined,
  savedFocusView: null,
  savedSelection: null,

  openLightbox: (items, initialIndex, sourceRect, savedFocus) => {
    set({
      isOpen: true,
      items,
      activeIndex: initialIndex,
      sourceRect,
      savedFocusView: savedFocus?.view ?? null,
      savedSelection: savedFocus?.selection ?? null,
    });
  },

  closeLightbox: () => {
    const { savedFocusView, savedSelection } = get();
    set({
      isOpen: false,
      items: [],
      activeIndex: 0,
      sourceRect: undefined,
      savedFocusView: null,
      savedSelection: null,
    });
    if (savedFocusView && savedFocusView.dom.isConnected) {
      savedFocusView.focus();
      if (savedSelection) {
        savedFocusView.dispatch({
          selection: savedSelection,
          scrollIntoView: true,
        });
      }
    }
  },

  setActiveIndex: (index) => set({ activeIndex: index }),
}));
