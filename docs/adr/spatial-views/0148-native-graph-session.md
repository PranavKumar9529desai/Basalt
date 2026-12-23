# ADR-0148: Native Core-Process Graph Session, Parallel Obsidian Physics, and Collision-Free Rendering

- **Status:** proposed
- **Date:** 2026-12-22
- **Cost claims:** yes
- **Amends:** [ADR-0014](0014-graph-view.md), [ADR-0140](../foundations/0140-data-flow-architecture.md) (decision 30)
- **Spec:** issue #583

## Decision

Graph force simulation moves out of the renderer into a single canonical native multi-threaded Rust engine inside the `core process` (`crates/basalt-graph` + Rayon). Both the WebGL2 fragment-shader simulation (`GraphSim`) and `crates/basalt-wasm/graph-wasm` are deleted so only one physics engine exists, superseding ADR-0140 decision 30 and replacing the WASM worker in ADR-0014.

Each open graph `leaf` (global or local) owns a `graph session` inside `VaultSession` (mirroring `base query session`, capped at 16 active sessions per vault with oldest-idle eviction, dropped atomically on vault switch, and closed on `leaf` unmount). The `graph session` evaluates filter queries (`tag:`, `path:`, text, orphans/tags/attachments/unresolved), ordered color-group rules, local-graph BFS, and incremental `VaultChangeBatch` updates directly against the `vault index`. Only active-subset render metadata (including a compact `u8` color-group index, `landmarkScore`, and `revealTime` for timelapse masks) and flat `Float32Array` positions cross `core port` via pull-paced, single-in-flight binary `step` requests. On cutover, the legacy `get_graph` bulk endpoint and `graph snapshot` path are deleted.

Physics keeps Obsidian's force laws (exact `/ min(deg_u, deg_v)` spring bias, `forceCollide(60)` separation, radial center pull, and `alphaTarget = 0.3` drag settling) parallelized with Rayon across quadtree build/compaction, Barnes-Hut repulsion, collision grid, center pull, and integration, plus high-scale guards (`theta = 1.2` and collision cell stride cap at `>= 5,000` nodes, `MAX_VELOCITY = 2500`, and finite-coordinate sanitization). Surviving node coordinates and velocities stay pinned in memory across filter toggles and `VaultChangeBatch` edits, with newly visible connected nodes seeded at visible neighbor centroids and unlinked new nodes seeded in Obsidian's outer annulus `[v, v + O]`. Disk layout caching (`localStorage` in `layoutCache.ts` and its ADR-0014 exemption) is deleted rather than migrated upfront; a single per-vault binary `VaultDb` layout entry remains an explicit deferred optimization if cold open latency proves noticeable in practice.

Rendering stays on WebGL2 with five visual and interaction invariants:
- Nodes draw as instanced quads at native DPR (removing `gl.POINTS` size/clipping caps and deleting `CONVERGE_SCALE = 0.5`).
- Edges use analytic 1 px fragment anti-aliasing, sub-pixel culling, deduplicated bidirectional line quads, and zoom/density-adaptive opacity so 180k–300k links at overview zoom remain legible instead of opaque grey fog.
- Hover highlighting matches Obsidian's polish: hovered incident edges, neighbor nodes, and the hovered node + ring lift above dimmed unrelated nodes/edges in Z-order, fade smoothly over frames (`0.1`/frame), and dim unrelated arrowheads to `0.2`.
- Hover picking and label viewport queries share one adaptive CPU spatial grid over the live `Float32Array` positions (deleting the offscreen GPU pick FBO and `gl.readPixels` stall); dragging uses an optimistic local cursor pin synced to the `graph session` with `alphaTarget = 0.3`.
- Labels use an importance-ranked, collision-free screen-space placement engine behind a decoupled `LabelPainter` (Cached Canvas2D for v1, zero overlap, zero per-frame `measureText` churn). Obsidian's zoom-fade remains the default, with two optional Display toggles: **Overview landmarks** (default OFF) and **Label halo** (default ON).
- First open fits the p90/p95 core node bounds (clamped to `scale <= 1.0`), and restored cameras validate against `isCameraViewingScene`. Both `core process` respawn and WebGL context loss recover transparently in place without remounting the `leaf`.

## Considered Options

- **Fix WebGL2 fragment-shader `GraphSim`:** Rejected. WebGL2 lacks compute shaders, SSBOs, atomics, and shared memory; `GraphSim` measured ~140 ms/step at 25k nodes on an iGPU [derived: `engineChoice.ts`], suffers warp divergence on CSR hubs and Jacobi instability on dense graphs, requires synchronous `gl.readPixels` stalls, and forces dual-engine maintenance.
- **Multilevel coarsening + ForceAtlas2 physics:** Implemented and A/B-tested in Phase 1, then rejected. While fast (`7–8.7 ms/step`), omitting `forceCollide` pulled linked leaves 3.3× tighter than Obsidian and multilevel pushed orphans onto an artificial outer ring, degrading the airy dandelion hub readability users expect on real `<1k` and `25k` vaults. Parallelized Obsidian physics achieved `13.57–13.95 ms/step` at 25k (`<1 ms/step` at 1k) with zero `NaN`s while preserving full visual parity.
- **WebGPU compute shaders (WGSL):** Rejected for the 25k–50k node target. Introduces a full WebGPU renderer + CPU fallback dual-engine tax aimed at 250k–1M+ scale that PKM vaults do not require.
- **Keep single-threaded `graph-wasm` worker:** Rejected. Measured 42–70 ms/step at 25k nodes (3–4× over a 16.6 ms frame) [hypothesis: local `node` probe on `graph_sim.wasm`, no archived scorecard yet] and forces full-graph serialization to JS only to copy filtered edges back into WASM.
- **Per-vault `VaultDb` layout cache (1-entry or 8-LRU) upfront:** Deferred. Adds cache invalidation complexity before measuring whether live native settling already feels instant in daily use.

## Phase 1 Acceptance Gate (Passed)

All checks verified on the 25k fixture vault (`temp_vault_1`) and real `<1k` vault (`obsidian`) before Phase 2–4 cutover (full verification archive will be attached when moving this ADR from `proposed` to `accepted`):

1. Native multi-threaded step latency `<= 16 ms` median at 25k notes (~180k edges, Tags ON and OFF): passed (`13.57 ms` Tags OFF, `13.95 ms` Tags ON; `0.94 ms` at 1k) [hypothesis: local release bench `graph_phase1_ab`, pending final archive].
2. Zero `NaN`/`Inf`, zero Barnes-Hut stack drops, and bounded radius across 500+ steps under extreme sliders (`Repel = 20`, `Link force = 1.0`, `Tags = ON`).
3. Visual A/B sign-off on real 1k and 25k vaults confirmed Obsidian physics parity with Rayon parallelization.
4. `bun run lint`, `typecheck`, and bounded graph tests green with no legacy graph-sim/WASM remnants left behind on Phase 4 cutover.

## Amendment (2026-12-23): above-threshold ForceAtlas2 restored

Product direction restores the multilevel coarsening + ForceAtlas2 path for
`Clustered`/`Auto` above the 5k node threshold while keeping Classic Obsidian
physics at or below 5k. This supersedes the rejection of that option for the
above-threshold path only; Classic remains the Obsidian-parity engine. The
Phase 1 tradeoffs noted above (no `forceCollide` in ForceAtlas2 and the
deterministic outer halo for orphans) are accepted for the above-threshold
path `[hypothesis: acceptable for large overview readability]`. `Clustered`
keeps the existing multilevel initialization, now wrapped by alpha cooling and
a max-displacement calm streak that freezes settled layouts.
