# Graph zoom bounce and label parity

## Scope and evidence standard

This note compares Basalt's graph camera/label pipeline with the supplied Obsidian graph bundle. The bundle is a reverse-engineered local artifact, not an official Obsidian implementation claim. REA is likewise a reverse-engineering toolkit: its project describes combining static analysis with runtime inspection and returning evidence plus limitations ([REA README](https://github.com/morluto/rea)). Accordingly, **Observed** statements below are tied to repository files or the local bundle; **Inference** statements are hypotheses about the reported bounce/drift; **Unknown** statements require instrumentation or a controlled reproduction.

## Observed facts

### Basalt's renderer and labels do not consume the same position source

- In `apps/desktop/src/renderer/features/graph/hooks/use-graph-engine/draw.ts:36-74`, `pumpSim()` advances the simulation every animation frame. With a simulation texture (`usesSimTexture`), it performs one CPU `sim.readPositions()` only to seed the initial frame, then keeps `ctx.frameRef.current.positions` unchanged while the GPU simulation continues. The source comment explicitly says the per-frame path is the sim state texture, not the CPU mirror (`draw.ts:50-54`).
- In `draw.ts:101-147`, the renderer receives the CPU `p` array via `renderer.setPositions(p)` only when its array identity changes, while `renderer.render()` runs every repaint. The renderer therefore draws from its live GPU simulation state when that mode is enabled, whereas the CPU array remains a snapshot.
- In `draw.ts:148-169`, `drawOverlayLabels()` receives that same CPU `p` array and projects each label through the current camera. Thus labels are intentionally fed the stale CPU mirror during live GPU simulation. This is the exact stale-readback seam: **GPU nodes advance every frame; labels read `ctx.frameRef.current.positions`, which is not refreshed until settle**. The result is a strong, code-supported explanation for label drift while nodes are moving.
- `collectSettledFrame()` (`draw.ts:76-90`) reads positions once after `sim.settled`, replacing the frame and marking the loop dirty. That should eventually restore parity after motion, but cannot prevent transient drift.

### Basalt camera motion is a velocity spring

`apps/desktop/src/renderer/features/graph/hooks/use-graph-engine/camera.ts:34-69` uses `spring = 0.18` and `damping = 0.74`. Each frame it adds the target error to accumulated velocity, damps the velocity, then updates scale and offsets. Settlement requires both positional and velocity tolerances (`camera.ts:53-59`). This is a second, independent animation loop from graph simulation.

Wheel zoom computes a multiplicative target. In `apps/desktop/src/renderer/features/graph/lib/interactions.ts:309-333`, standard wheel and Ctrl/pinch input call `zoomAt`; the supplied implementation's target-scale formula is `Math.pow(1.5, -deltaY / 120)` (repository search/evidence supplied with this assignment). Pan updates both the view and any active camera target (`interactions.ts:317-325`, `375-387`).

### Obsidian bundle's documented comparison behavior

The local artifact `/home/pranav/Projects/obsidian-bundle/graph/README.md` identifies itself as reverse-engineered Obsidian 1.14+ internals (README lines 1-3). It documents:

- multiplicative wheel target: `targetScale *= 1.5^(-Δ/120)`, clamped to `[1/128, 8]` (README lines 61-63);
- easing: `scale += (targetScale - scale) * 0.85` (README lines 61-64);
- inverse-square-root node scaling and logarithmic label fade (README lines 52-59);
- Pixi sprite batching, lazy allocation, and idle render suspension (README lines 67-84).

`/home/pranav/Projects/obsidian-bundle/graph/options-schema.json:32-42` records defaults such as `textFadeMultiplier: 0`, `nodeSizeMultiplier: 1`, `lineSizeMultiplier: 1`, and `scale: 1`. These are useful comparison data, not an API contract.

Official PixiJS documentation supports only the general rendering principles, not the bundle's private Obsidian details: sprites are the fastest/batchable path and scene objects inherit transforms ([PixiJS performance tips](https://pixijs.com/8.x/guides/concepts/performance-tips), [scene objects](https://pixijs.com/8.x/guides/components/scene-objects)). It specifically cautions that changing text every frame can be expensive. Nothing in those docs justifies replacing Basalt's renderer for this synchronization bug.

## Root causes and hypotheses

### Root cause A — confirmed architectural mismatch, likely label drift cause

**Observed:** live GPU simulation and CPU overlay labels use different position timelines (the seam above). **Inference:** when simulation alpha is nonzero, node pixels move every frame but labels remain at the last CPU readback, producing visible drift. The 150 ms/non-live readback throttle described by `draw.ts:27-33` would also make a non-texture path visibly lag during motion, though the GPU-texture path is the clearest mismatch.

### Root cause B — likely zoom bounce from spring mismatch/overshoot

**Observed:** Basalt uses a second-order velocity spring (`0.18`, `0.74`), while the supplied Obsidian artifact documents a direct 0.85 interpolation. **Inference:** Basalt can overshoot or oscillate around its target after wheel input, especially when repeated wheel events update an already-moving target and velocity is retained. The multiplicative target factor itself matches the local artifact's `1.5^(-Δ/120)`, so the easing/velocity model—not the wheel exponent—is the main parity difference evidenced here.

**Unknown:** whether the reported “bounce” is camera scale overshoot, offset compensation around the pointer, browser wheel delta normalization, or a visual interaction between zoom and simulation movement. No frame trace or reproduction metrics are present in the repository evidence.

## Unknowns requiring measurement

1. Does `renderer.setView()` apply exactly the same transform used by `drawOverlayLabels.project()`? The call sites show both receive the same `v`, but renderer internals were not inspected here.
2. Does the renderer's simulation-texture shader expose a readback/API that can provide current positions without a GPU stall? The current `GraphRenderer` contract and shader implementation are outside this note's inspected evidence.
3. Is label drift proportional to the 150 ms CPU readback interval, or does it persist until settle only on `usesSimTexture`? Instrument timestamps and compare GPU node coordinates with label coordinates during reheating.
4. Are wheel events coalesced or bursty on the target platforms, and what are actual `deltaY` distributions? Capture event sequences and camera scale/velocity per animation frame.
5. Does changing only the camera spring reproduce bounce with a static graph? A static-positions test separates camera behavior from simulation motion.

## Conservative implementation plan

1. **Prove the seam first.** Add temporary diagnostics (not part of this research note) recording frame time, `sim.alphaValue`, `usesSimTexture`, CPU-read timestamp, view scale, and a selected node's GPU-vs-label projected coordinates. Reproduce with a moving graph and with a static graph while zooming.
2. **Fix the smallest synchronization boundary.** Prefer an existing renderer/readback or shared position-buffer API so labels consume the same current positions as the node renderer. If no non-stalling readback exists, update labels only at a documented cadence or during settle and explicitly accept that trade-off; do not pretend that a stale CPU snapshot is frame-parity data.
3. **Tune camera behavior independently.** In a static graph, compare Basalt's velocity spring (`0.18`, `0.74`) against the bundle's documented direct easing (`0.85`) while preserving the already-matching multiplicative wheel target. Choose the least oscillatory model that meets pointer-anchored zoom requirements, then add regression coverage for monotonic settling and repeated wheel input.
4. **Keep rendering architecture unchanged.** Preserve the current Pixi/WebGL renderer, overlay canvas, and GPU simulation unless measurements show a separate renderer defect. Pixi's official guidance says sprites are efficient and that text updates can be costly; it does not suggest a wholesale rewrite for a stale-data handoff.
5. **Validate parity, not screenshots alone.** Check node/label displacement over time, final settled alignment, pointer anchor invariance, and no-regression behavior for pan, drag reheating, hover labels, and idle settling.

## Why a large Pixi/REA rewrite is not justified

The evidence identifies a narrow data-consistency seam and a separately parameterized camera spring. A large Pixi rewrite would change batching, transforms, and text behavior without addressing which position source labels read. REA is an investigation/evidence workflow, not a replacement renderer ([REA README](https://github.com/morluto/rea)); its own evidence-oriented limitations argue for measuring the current seam before inferring undocumented internals. Likewise, official Pixi docs describe scene transforms, batching, and performance trade-offs, but do not establish that Basalt's Pixi layer is the cause. The lowest-risk path is therefore to align the label data source and tune/replace only the camera easing after reproduction—not to port Obsidian's private architecture or introduce a new Pixi/REA stack.

## Sources

- Basalt `apps/desktop/src/renderer/features/graph/hooks/use-graph-engine/draw.ts:36-74,76-90,92-169` (simulation stepping, readback, renderer upload, labels).
- Basalt `apps/desktop/src/renderer/features/graph/hooks/use-graph-engine/camera.ts:34-69` (spring, damping, settlement).
- Basalt `apps/desktop/src/renderer/features/graph/lib/interactions.ts:309-333,375-387` (wheel/pan interaction and target updates).
- Local reverse-engineered artifact: `/home/pranav/Projects/obsidian-bundle/graph/README.md:1-3,52-84`.
- Local options artifact: `/home/pranav/Projects/obsidian-bundle/graph/options-schema.json:32-42`.
- REA project and evidence-oriented workflow: <https://github.com/morluto/rea>.
- PixiJS official performance guidance: <https://pixijs.com/8.x/guides/concepts/performance-tips>.
- PixiJS official scene-object transforms: <https://pixijs.com/8.x/guides/components/scene-objects>.
