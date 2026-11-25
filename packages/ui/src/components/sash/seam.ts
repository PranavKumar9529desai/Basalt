import "../../styles/sash.css";

export type SashSeamEdge = "start" | "end" | "top" | "bottom";

const SEAM_CLASS_MAP: Record<SashSeamEdge, string> = {
  start: "sat-seam-start",
  end: "sat-seam-end",
  top: "sat-seam-top",
  bottom: "sat-seam-bottom",
};

/**
 * Returns the canonical `.sat-seam-*` class names for static workspace
 * boundaries so every chrome edge reads `--sat-sash-idle` and
 * `--sat-sash-line-width` from one source of truth.
 */
export function sashSeamClass(...edges: SashSeamEdge[]): string {
  return edges.map((edge) => SEAM_CLASS_MAP[edge]).join(" ");
}
