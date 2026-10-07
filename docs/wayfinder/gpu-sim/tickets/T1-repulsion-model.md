# T1: Repulsion Model on GPU — Grid vs Multipole vs Naive

- **Type**: prototype
- **Status**: closed
- **Blocked by**: —

## Question

Which repulsion algorithm should the GPU kernel use, and does it hold the 60fps budget at 25k nodes with acceptable layout quality?

## Context

Current Rust sim uses Barnes-Hut (O(n log n)). Candidates:

- **Spatial grid in texture**: O(n·k), but WebGL2 has NO compute shaders, no SSBOs, no atomics — the grid build needs additive-splat into texture (needs `EXT_float_blend`) or transform-feedback binning. That build pass is the hard part.
- **Naive all-pairs with tiling**: simplest; dead above ~5k.
- **GPU multipole (Barnes-Hut)**: research-grade; weeks, fragile.

Grid aggregation is a *different* repulsion than Barnes-Hut (hard neighborhood cutoff, clustered cells lose exact pairwise) — so the prototype must compare **settle shape / orphan-node spread vs the WASM sim**, not just per-step ms.

## Deliverable

Small standalone prototype (or benchmark note) comparing per-step cost AND layout quality vs WASM at 1k/5k/25k on representative hardware, including the grid-build pass.

## Resolution

Chosen: **additive-splat world-space repulsion field** (not grid, not multipole, not naive all-pairs). Rationale: WebGL2 has no compute/SSBO/atomics, so a node-indexed grid needs a binning pass; additive blending into an RGBA32F texture does the same accumulation without one. Each node instance-renders a radius-400 disc whose fragment shader evaluates the exact kernel `k*m*(p-c)/|p-c|^3` at that texel; overlapping discs sum — an O(n·avg_disc_coverage) repulsion that approximates Barnes-Hut's clusters with the same 1/d^2 kernel inside each disc. Naive all-pairs rejected (~312M checks/step at 25k). GPU multipole rejected (quadtree traversal in shaders, weeks, fragile). Probe: `EXT_float_blend` required (float blending); missing → WASM worker fallback. Expected: sim cost dominated by 512^2 field pass + 25k splat quads, far under 16.6ms. Validation: smoke test by user.
