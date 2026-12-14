import { useZoomIndicatorStore } from "../lib/zoomIndicatorStore";

/**
 * Transient HUD pill shown at the bottom-center of the viewport whenever
 * app zoom (`Ctrl++`/`-`/`0`) or editor font size (`Ctrl+Wheel`) changes.
 */
export function ZoomIndicatorPill() {
  const label = useZoomIndicatorStore((s) => s.label);
  const visible = useZoomIndicatorStore((s) => s.visible);

  if (!visible || !label) return null;

  return (
    <output
      aria-live="polite"
      data-testid="zoom-indicator-pill"
      className="pointer-events-none fixed bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact font-medium text-[var(--sat-text-primary)] shadow-md select-none"
    >
      {label}
    </output>
  );
}
