export type SashBorderEdge = "start" | "end" | "top" | "bottom";

const BORDER_CLASS_MAP: Record<SashBorderEdge, string> = Object.freeze({
  start: "sat-sash-border-start",
  end: "sat-sash-border-end",
  top: "sat-sash-border-top",
  bottom: "sat-sash-border-bottom",
});

/**
 * Returns `.sat-sash-border-*` class names for static workspace sashes so
 * every fixed boundary reads `--sat-sash-idle` and `--sat-sash-line-width`
 * without adding interactive drag/focus semantics.
 */
export function sashBorder(...edges: SashBorderEdge[]): string {
  return edges.map((edge) => BORDER_CLASS_MAP[edge]).join(" ");
}
