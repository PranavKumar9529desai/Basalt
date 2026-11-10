//! Camera intent shared by the wheel, the keys and the per-frame integrator.
//! One shape and one constructor, so the anchor rule cannot drift between the
//! three places that create it.

export interface CameraMotion {
  targetScale: number;
  targetOx: number;
  targetOy: number;
  /** Screen point (CSS px) the zoom stays glued to; null = plain pan flight.
   *  The integrator re-derives the pan from it every frame, which is what keeps
   *  Obsidian's zoom from drifting under the cursor. */
  anchor: { x: number; y: number } | null;
}

/** A motion that starts at the current view and moves nowhere yet. */
export function createCameraMotion(view: {
  scale: number;
  ox: number;
  oy: number;
}): CameraMotion {
  return {
    targetScale: view.scale,
    targetOx: view.ox,
    targetOy: view.oy,
    anchor: null,
  };
}
