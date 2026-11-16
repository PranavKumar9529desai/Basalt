/**
 * Geometry of the miniature, in the window's own pixels.
 *
 * These are the *app's* numbers, not a designer's: the parity test in
 * `ThemePreviewCard.test.tsx` asserts each one against
 * `packages/theme/tokens/component.json`, so a chrome change cannot leave the
 * preview drawing an older window.
 */
export const MINI_GEOMETRY = {
  width: 1180,
  height: 700,
  /** `chrome.ribbonWidth` */
  ribbon: 44,
  /** `chrome.headerHeight` */
  band: 40,
  /** `chrome.tabHeight` */
  tab: 39,
  /** `chrome.statusBarHeight` */
  status: 18,
  /** Left dock column; the app sizes it per view, the preview fixes it. */
  dock: 280,
  /** Leaf header row above the prose. */
  leafHeader: 34,
  /** File-tree row height. */
  row: 24,
} as const;

/** Width of the displayed card; the miniature is zoomed by `cardWidth / width`. */
export const MINI_CARD_WIDTH = 720;
