/**
 * Live Preview — parse budgets shared by the windowed collector walk.
 *
 * There is no document-size threshold: the unit of work is a window, so a
 * build is bounded by what is visible regardless of note length.
 */

/** Viewport-window parse budget: ~1 frame. When the budget is hit the build
 *  decorates the parsed prefix and the view plugin rebuilds when the
 *  background parse grows the tree. */
export const PARSE_BUDGET_MS = 16;

/** Whole-document parse budget for the PDF/print snapshot, off the keystroke
 *  path. */
export const FULL_PARSE_BUDGET_MS = 300;

/** Parse headroom past the window end, in characters (Obsidian uses 2000). */
export const PARSE_LOOKAHEAD_CHARS = 2048;
