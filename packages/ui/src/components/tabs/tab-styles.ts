import { sashBorder } from "../sash";

/**
 * Shared tab anatomy — the recovered Obsidian tab contract.
 *
 * Every tab strip in the app (pane tabs and side-dock tabs) renders from these
 * classes so the two regions cannot drift apart again. Sizes come from the
 * generated chrome tokens (`--sat-chrome-*`, see packages/theme/tokens/
 * component.json → chrome):
 *
 *   container   fills the header band, bottom-aligned, own 1px bottom rule
 *   tab         tab height, 10px top radius
 *   active tab  pane background (`--tab-background-active`), primary text
 *   idle tab    muted text, hover surface 3
 *
 * Behavior stays per-region (pane tabs have drag/drop + overflow, dock tabs
 * have context menus + pin); only the visual grammar is shared.
 */
export const TAB_STRIP_CLASS =
  `flex h-[var(--sat-chrome-header-height)] shrink-0 items-end gap-0 ${sashBorder("bottom")} bg-[var(--sat-surface-2)]`;

export const TAB_SHELL_CLASS =
  "relative flex h-[var(--sat-chrome-tab-height)] min-w-0 items-center rounded-t-[10px] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)]";

export const TAB_ACTIVE_CLASS =
  "bg-[var(--sat-editor-background)] text-[var(--sat-text-primary)]";

export const TAB_IDLE_CLASS =
  "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
