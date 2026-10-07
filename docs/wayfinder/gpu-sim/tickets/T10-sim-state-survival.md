# T10: Sim-State Survival — Context Loss & Mid-Session Failover

- **Type**: research
- **Status**: closed
- **Blocked by**: T2, T3

## Question

Today renderer state reconstructs from CPU arrays. After GPU sim, the textures are the ONLY copy of pos+vel+alpha+pins. How do we snapshot full state for GPU→WASM failover and reseed after WebGL context loss/restore?

## Resolution

Chosen: **additive-splat world-space repulsion field** (not grid, not multipole, not naive all-pairs). Rationale: WebGL2 has no compute/SSBO/atomics, so a node-indexed grid needs a binning pass; additive blending into an RGBA32F texture does the same accumulation without one. Each node instance-renders a radius-400 disc whose fragment shader evaluates the exact kernel `k*m*(p-c)/|p-c|^3` at that texel; overlapping discs sum — an O(n·avg_disc_coverage) repulsion that approximates Barnes-Hut's clusters with the same 1/d^2 kernel inside each disc. Naive all-pairs rejected (~312M checks/step at 25k). GPU multipole rejected (quadtree traversal in shaders, weeks, fragile). Probe: `EXT_float_blend` required (float blending); missing → WASM worker fallback. Expected: sim cost dominated by 512^2 field pass + 25k splat quads, far under 16.6ms. Validation: smoke test by user.
