# T7: Position Source for Draw Shaders

- **Type**: grilling
- **Status**: closed
- **Blocked by**: T4

## Question

Should nodes/arrows/picking shaders migrate to texelFetch-from-position-texture, or keep the per-frame attribute upload? Edges already have a texelFetch path (`VERT_EDGE_TEX`). Tradeoff: fewer buffer uploads vs twelve small shader edits + picking correctness.

## Resolution

No draw-shader migration: nodes/picking keep per-frame attribute upload (momentum: vertex-shader texelFetch needs a positions readable by the *sim's* front FBO; routing every consumer through one texture adds lifetime coupling for zero measured win). Edges already fetch from a positions texture via `VERT_EDGE_TEX`. Arrows stay CPU-built. The CPU readback feeds the existing `setPositions` upload path, so the whole render pipeline is untouched — the sim is a drop-in replacement for the worker.
