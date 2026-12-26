import { createSignalStore, type SignalStore } from "@workspace/utils/pure";

/**
 * SettingsModalStore — the modal shell's UI state (ADR-030).
 *
 * Section definitions live in the settings registry (`registry.ts`),
 * not here — this store tracks only transient modal state: open/closed,
 * which section is active, and the deep-search query. If a plugin
 * unregisters the active section, the panel falls back to "general".
 */
const ZOOM_INDICATOR_DURATION_MS = 1200;

export interface ZoomIndicatorState {
  label: string | null;
  visible: boolean;
}

export interface SettingsModalState {
  isOpen: boolean;
  activeSection: string;
  searchQuery: string;
  zoomIndicator: ZoomIndicatorState;
  open: (section?: string) => void;
  close: () => void;
  setActiveSection: (id: string) => void;
  setSearchQuery: (query: string) => void;
}

export type SettingsModalStore = SignalStore<SettingsModalState>;

export interface SettingsModalController extends SettingsModalStore {
  showZoomIndicator(label: string): void;
  resetZoomIndicatorForTest(): void;
  dispose(): void;
}

export function createSettingsModalStore(): SettingsModalController {
  let zoomHideTimer: ReturnType<typeof setTimeout> | null = null;
  const store = createSignalStore<SettingsModalState>((set, get) => ({
    isOpen: false,
    activeSection: "general",
    searchQuery: "",
    zoomIndicator: { label: null, visible: false },

    open: (section) =>
      set({
        isOpen: true,
        activeSection: section ?? get().activeSection,
        searchQuery: "",
      }),
    close: () => set({ isOpen: false }),
    setActiveSection: (id) => set({ activeSection: id }),
    setSearchQuery: (query) => set({ searchQuery: query }),
  }));

  const clearTimer = (): void => {
    if (zoomHideTimer !== null) {
      clearTimeout(zoomHideTimer);
      zoomHideTimer = null;
    }
  };

  return {
    ...store,
    showZoomIndicator(label: string): void {
      clearTimer();
      store.setState({ zoomIndicator: { label, visible: true } });
      zoomHideTimer = setTimeout(() => {
        zoomHideTimer = null;
        store.setState((state) => ({
          zoomIndicator: { ...state.zoomIndicator, visible: false },
        }));
      }, ZOOM_INDICATOR_DURATION_MS);
    },
    resetZoomIndicatorForTest(): void {
      clearTimer();
      store.setState({ zoomIndicator: { label: null, visible: false } });
    },
    dispose(): void {
      clearTimer();
    },
  };
}
