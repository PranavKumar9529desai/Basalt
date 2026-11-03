import { useTabsStore } from "../features/tabs";
import {
  BAND_TRAILING_GUTTER_MAC_PX,
  BAND_TRAILING_GUTTER_PX,
  isMacPlatform,
} from "./WindowControls";

/**
 * Band-edge reservations for frame-owned chrome.
 *
 * The dock toggles and caption buttons are mounted once by `WorkspaceFrame`, so
 * whichever cell sits at a window edge must stop short of them: the side dock
 * when it is open, the edge pane's tab strip when it is collapsed. Only the
 * leftmost/rightmost pane on the top edge renders these (`bandEdgePaneIds`), and
 * they are the only pane-level subscribers to dock state.
 */
export function BandTrailingGap({ enabled }: { enabled: boolean }) {
  const dockCollapsed = useTabsStore((s) => s.docks.right?.collapsed ?? true);
  if (!enabled || !dockCollapsed) return null;
  return (
    <div
      aria-hidden="true"
      data-band-trailing-gap=""
      className="shrink-0 bg-[var(--sat-surface-2)]"
      style={{
        width: `${isMacPlatform() ? BAND_TRAILING_GUTTER_MAC_PX : BAND_TRAILING_GUTTER_PX}px`,
      }}
    />
  );
}

/** macOS traffic-light inset, reserved by the closed left dock's edge pane. */
export function BandLeadingGap({ enabled }: { enabled: boolean }) {
  const dockCollapsed = useTabsStore((s) => s.docks.left?.collapsed ?? false);
  if (!enabled || !isMacPlatform() || !dockCollapsed) return null;
  return (
    <div
      aria-hidden="true"
      data-band-leading-gap=""
      className="basalt-drag-region w-[34px] shrink-0"
    />
  );
}
