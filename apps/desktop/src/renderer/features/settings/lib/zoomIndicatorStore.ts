import { create } from "zustand";

const INDICATOR_DURATION_MS = 1200;

interface ZoomIndicatorState {
  label: string | null;
  visible: boolean;
}

export const useZoomIndicatorStore = create<ZoomIndicatorState>(() => ({
  label: null,
  visible: false,
}));

let hideTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Show a transient zoom feedback pill (e.g. `"120%"` or `"18px"`) that
 * auto-fades after a short delay, resetting its timer on consecutive steps.
 */
export function showZoomIndicator(label: string): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  useZoomIndicatorStore.setState({ label, visible: true });
  hideTimer = setTimeout(() => {
    hideTimer = null;
    useZoomIndicatorStore.setState({ visible: false });
  }, INDICATOR_DURATION_MS);
}

/** Test-only helper to clear any pending timer and reset store state. */
export function resetZoomIndicatorForTest(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  useZoomIndicatorStore.setState({ label: null, visible: false });
}
