import type { SelectionStats } from "../lib/selectionStats";
import type { LightboxImage } from "@workspace/ui/components/lightbox";
import type { EditorView } from "@codemirror/view";
import type { EditorSelection } from "@codemirror/state";
import { createSignalStore, type SignalStore } from "@workspace/utils/pure";

/**
 * Status-bar metrics for the focused editor: debounced document + selection
 * counts. Deliberately does NOT sync full content per keystroke.
 */
export interface EditorStatusState {
  docStats: SelectionStats | null;
  selectionStats: SelectionStats | null;
  setDocStats: (stats: SelectionStats | null) => void;
  setSelectionStats: (stats: SelectionStats | null) => void;
  clearStats: () => void;
}

export type EditorStatusStore = SignalStore<EditorStatusState>;

export function createEditorStatusStore(): EditorStatusStore {
  return createSignalStore<EditorStatusState>((set, get) => ({
    docStats: null,
    selectionStats: null,
    setDocStats: (stats) => {
      const current = get().docStats;
      if (
        current === stats ||
        (current !== null &&
          stats !== null &&
          current.words === stats.words &&
          current.characters === stats.characters)
      ) {
        return;
      }
      set({ docStats: stats });
    },
    setSelectionStats: (stats) => {
      const current = get().selectionStats;
      if (
        current === stats ||
        (current !== null &&
          stats !== null &&
          current.words === stats.words &&
          current.characters === stats.characters)
      ) {
        return;
      }
      set({ selectionStats: stats });
    },
    clearStats: () => {
      const state = get();
      if (state.docStats === null && state.selectionStats === null) return;
      set({ docStats: null, selectionStats: null });
    },
  }));
}

export interface TableCursorState {
  tableCursor: { inTable: boolean; row: number; col: number } | null;
  setTableCursor: (
    state: { inTable: boolean; row: number; col: number } | null,
  ) => void;
}

export type TableCursorStore = SignalStore<TableCursorState>;

export function createTableCursorStore(): TableCursorStore {
  return createSignalStore<TableCursorState>((set) => ({
    tableCursor: null,
    setTableCursor: (state) => set({ tableCursor: state }),
  }));
}

export interface RenameSignalState {
  tabId: string | null;
  seq: number;
  request: (tabId: string) => void;
}

export type RenameSignalStore = SignalStore<RenameSignalState>;

export function createRenameSignalStore(): RenameSignalStore {
  return createSignalStore<RenameSignalState>((set, get) => ({
    tabId: null,
    seq: 0,
    request: (tabId) => set({ tabId, seq: get().seq + 1 }),
  }));
}

export interface LightboxState {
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

export type LightboxStore = SignalStore<LightboxState>;

export function createLightboxStore(): LightboxStore {
  return createSignalStore<LightboxState>((set, get) => ({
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
}
