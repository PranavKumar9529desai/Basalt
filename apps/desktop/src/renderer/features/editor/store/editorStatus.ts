import type { SelectionStats } from "../lib/selectionStats";
import type { LightboxImage } from "@workspace/ui/components/lightbox";
import type { EditorView } from "@codemirror/view";
import type { EditorSelection } from "@codemirror/state";
import { createVanillaStore } from "@workspace/ui/components/vanillaStore";

/**
 * Status-bar metrics for the focused editor: debounced document + selection
 * counts. Deliberately does NOT sync full content per keystroke.
 */
export interface EditorStatusStore {
  docStats: SelectionStats | null;
  selectionStats: SelectionStats | null;
  setDocStats: (stats: SelectionStats | null) => void;
  setSelectionStats: (stats: SelectionStats | null) => void;
  clearStats: () => void;
}

export const useEditorStatusStore = createVanillaStore<EditorStatusStore>(
  (set, get) => ({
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
  }),
);

export interface TableCursorStore {
  tableCursor: { inTable: boolean; row: number; col: number } | null;
  setTableCursor: (
    state: { inTable: boolean; row: number; col: number } | null,
  ) => void;
}

export const useTableCursorStore = createVanillaStore<TableCursorStore>(
  (set) => ({
    tableCursor: null,
    setTableCursor: (state) => set({ tableCursor: state }),
  }),
);

export interface RenameSignalStore {
  tabId: string | null;
  seq: number;
  request: (tabId: string) => void;
}

export const useRenameSignalStore = createVanillaStore<RenameSignalStore>(
  (set, get) => ({
    tabId: null,
    seq: 0,
    request: (tabId) => set({ tabId, seq: get().seq + 1 }),
  }),
);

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

export const useLightboxStore = createVanillaStore<LightboxStore>((set, get) => ({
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
