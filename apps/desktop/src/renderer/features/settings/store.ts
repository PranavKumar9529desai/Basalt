import { createVanillaStore } from "@workspace/ui/components/vanillaStore";

/**
 * SettingsModalStore — the modal shell's UI state (ADR-030).
 *
 * Section definitions live in the settings registry (`registry.ts`),
 * not here — this store tracks only transient modal state: open/closed,
 * which section is active, and the deep-search query. If a plugin
 * unregisters the active section, the panel falls back to "general".
 */
const ZOOM_INDICATOR_DURATION_MS = 1200;

interface ZoomIndicatorState {
  label: string | null;
  visible: boolean;
}

interface SettingsModalStore {
  isOpen: boolean;
  activeSection: string;
  searchQuery: string;
  zoomIndicator: ZoomIndicatorState;
  open: (section?: string) => void;
  close: () => void;
  setActiveSection: (id: string) => void;
  setSearchQuery: (query: string) => void;
}

export const useSettingsModalStore = createVanillaStore<SettingsModalStore>(
  (set, get) => ({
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
  }),
);

let zoomHideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Show a transient zoom feedback pill (e.g. `"120%"` or `"18px"`) that
 * auto-fades after 1200ms, resetting its timer on consecutive steps.
 */
export function showZoomIndicator(label: string): void {
  if (zoomHideTimer !== null) {
    clearTimeout(zoomHideTimer);
    zoomHideTimer = null;
  }
  useSettingsModalStore.setState({ zoomIndicator: { label, visible: true } });
  zoomHideTimer = setTimeout(() => {
    zoomHideTimer = null;
    useSettingsModalStore.setState((state) => ({
      zoomIndicator: { ...state.zoomIndicator, visible: false },
    }));
  }, ZOOM_INDICATOR_DURATION_MS);
}

/** Test-only helper to clear any pending timer and reset zoom indicator state. */
export function resetZoomIndicatorForTest(): void {
  if (zoomHideTimer !== null) {
    clearTimeout(zoomHideTimer);
    zoomHideTimer = null;
  }
  useSettingsModalStore.setState({
    zoomIndicator: { label: null, visible: false },
  });
}
