/** Shared class strings for the composer overlay, so the calendar and the
 *  option rows cannot drift apart in hover/row treatment. */
export const HOVER_WASH =
  "hover:bg-[color-mix(in_oklch,var(--sat-text-muted)_14%,transparent)]";

export const ROW_BASE =
  "flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body transition-colors";
export const ROW_SELECTED =
  "bg-[var(--sat-wash-active)] font-medium text-[var(--sat-text-primary)]";
export const ROW_IDLE = "text-[var(--sat-text-primary)]";

export const DAY_BUTTON =
  "relative flex size-(--cell-size) items-center justify-center rounded-[var(--sat-radius-sm)] tabular-nums outline-hidden transition-colors";
