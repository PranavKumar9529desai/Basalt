// Centralized node-sizing policy for the graph (ADR-014, degree-based sizing).
//
// One pure source of truth mapping a node's "importance" to a drawn **radius**
// in CSS px (Obsidian's `getSize()` is the circle radius; the vertex shader
// doubles it into the point diameter). Keeping it out of Graph/renderer means
// the scaling law and its constants live in exactly one place — unit-testable
// in isolation and easy to expose via settings later (wrap `computeNodeSize`
// in a `useNodeScale` hook then; the function is already the single seam).
//
// importance = link degree for note nodes, note count for tag nodes.
export interface ScaleConfig {
  min: number; // minimum drawn radius (CSS px) — default 8
  max: number; // maximum drawn radius (CSS px) — default 30
  gain: number; // sqrt gain — default 3
}

const DEFAULT_SCALE: ScaleConfig = {
  min: 8,
  max: 30,
  gain: 3,
};

export function computeNodeSize(
  importance: number,
  cfg: ScaleConfig = DEFAULT_SCALE,
): number {
  const r = cfg.gain * Math.sqrt(Math.max(0, importance) + 1);
  return Math.min(cfg.max, Math.max(cfg.min, r));
}
