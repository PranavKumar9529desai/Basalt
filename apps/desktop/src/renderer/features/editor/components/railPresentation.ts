export interface RailRowPresentation {
  readonly className: string;
}

const ROW_BASE =
  "w-full justify-start rounded-[6px] sat-type-compact font-medium text-[var(--sat-text-primary)] hover:text-[var(--sat-text-primary)]";

/**
 * One presentation policy for rail rows: heading rows use the compact role
 * with stronger weight and primary text; active state adds the active wash.
 */
export function railRowPresentation(active: boolean): RailRowPresentation {
  const activeClass = active ? "bg-[var(--sat-wash-active)]" : "";
  return {
    className: `${ROW_BASE} ${activeClass}`.trim(),
  };
}
