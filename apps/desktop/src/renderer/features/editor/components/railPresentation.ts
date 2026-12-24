import type { RailRole } from "@workspace/editor";

export interface RailRowPresentation {
  readonly className: string;
}

const ROW_BASE =
  "w-full justify-start rounded-[6px] sat-type-compact hover:text-[var(--sat-text-primary)]";

const ROLE_CLASS: Record<RailRole, string> = {
  heading: "font-medium text-[var(--sat-text-primary)]",
};

/**
 * One presentation policy for every rail role: headings use the compact role
 * with stronger weight and primary text; active state adds a subtle surface.
 */
export function railRowPresentation(
  role: RailRole,
  active: boolean,
): RailRowPresentation {
  const activeClass = active ? "bg-[var(--sat-surface-2)]" : "";
  return {
    className: `${ROW_BASE} ${ROLE_CLASS[role]} ${activeClass}`,
  };
}
