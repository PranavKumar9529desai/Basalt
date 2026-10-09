# Wayfinder Map: GPU Simulation in the Graph Renderer

> Canonical planning artifact. Tickets live in `tickets/`.
> Frontier query: open tickets (`status: open`) with no unresolved `Blocked by` entries, in ticket order.
> Resolving: write the answer into the ticket's **Resolution** section, flip `status: closed`, append a gist line to **Decisions so far** below.

## Destination

Move the graph force simulation from the WASM/CPU worker onto the GPU, inside our own WebGL2 renderer (`packages/graph`), keeping the Obsidian-style graph UI and all existing draw code untouched, and falling back to the WASM worker when no usable GPU exists. Reaching the end of this map means:

1. The four physics forces (repulsion, spring, gravity, damping) run in fragment-shader passes, ping-ponging position/velocity textures.
2. 60fps simulation at 25k nodes (stretch: usable at 50k) on Windows/Linux/macOS hardware GPUs.
3. Software-GPU / missing `EXT_color_buffer_float` → automatic fallback to today's `graphWorker.ts` WASM path, no user-facing change.
4. Labels, hover, and drag still receive CPU positions with today's semantics; node positions are not persisted today and remain out of scope.
5. The VaultDb (redb, ADR-052) loading path feeds the graph; no regression in boot or note-click latency.

## Notes

- Domain: graph rendering + compute. Skills to consult: `codebase-design`, `grilling`, `domain-modeling`, `prototype`.
- Infrastructure context (fixed, do not relitigate):
  - Renderer lives in `packages/graph` (ADR-014/ADR-036); four draw programs; edges already have a `texelFetch` position-texture path (`VERT_EDGE_TEX`).
  - Sim today: `crates/basalt-graph` (Barnes-Hut quadtree, velocity Verlet) → `graph_sim.wasm` → `features/graph/lib/graphWorker.ts` → Float32Array per frame → `setPositions()`.
  - Node program uses `aPos` attributes per frame; edges can use the texture; picking pass also attribute-based.
  - `features/graph` cannot be imported by `packages/`; sim module must not import features.
  - Benchmark at ≥25k scale or the numbers are marketing (AGENTS.md §6, ADR-045); gates run on target hardware, not CI.
- Justification for GPU sim: ADR-036 gated `graph_step` at ~13.7ms @25k (inside budget but leaves no headroom for 50k) and the per-frame worker transferable copy; GPU removes both. Linux = WebKitGTK + Mesa, weakest WebGL2-float platform — must be in the acceptance matrix.
- **Deferred questions** (user said "need to think"): repulsion model, readback cadence — captured as open tickets below.

## Decisions so far

- (2026-10-07, session) Sim step lives inside `packages/graph` as an opt-in module (`GraphSim`); amendment to ADR-014 forthcoming.
- (2026-10-07, session) Target: same ~4 forces, same physics feel as the WASM sim; zero UI change; no new external dependencies; browser-compatible WebGL2 only (portable Win/Linux/macOS).

- (2026-10-07, T1 closed) Repulsion model: additive-splat world-space force field into RGBA32F (radius 400, 512^2 texture), not binned grid (no compute/SSBO/atomics in WebGL2), not GPU quadtree.
- (2026-10-07, T4 closed) Node state: RGBA32F `(x,y,vx,vy)` ping-pong, meta RGBA32F (mass), force RGBA32F, field RGBA32F; NEAREST filters.
- (2026-10-07, T5 closed) Physics parity confirmed: kernel mirrors ForceGraph exactly (spring -k(d-L)/d, gravity min(g·d,2.5), damping 0.88, alpha decay 0.99 floor 0.015, stop <0.03, dt 0.35, maxV 25, mass 1+degree, golden-spiral seed).
- (2026-10-07, T9 closed) Drag pin = texSubImage2D(x,y,0,0) on both state textures + alpha reheat. Subset change = full rebuild.
- (2026-10-07, T2 closed) Per-frame sync RGBA/FLOAT readPixels into a reused Float32Array; async PBO deferred.
- (2026-10-07, T11 closed) Seam: scene creates sim → simRef; loader skips worker when sim present; draw loop pumps; interactions route pin/reheat through sim.
- (2026-10-07, T12 closed) Filter/localGraph subset change = full `GraphSim.build` rebuild, alpha reset.
- (2026-10-07, T7 closed) No draw-shader migration — sim readback feeds existing `setPositions` upload; edges already use VERT_EDGE_TEX.
- (2026-10-07, T3 closed) `GraphSim.isSupported` probe gates GPU vs WASM worker; no user-facing branch.
- (2026-10-07, T10 closed) Failover = full sim reset (worker graph_build reseed); context-restore rebuild documented as a gap.
- (2026-10-07, T6 closed) VaultDb/redb is orthogonal load-path optimization; get_graph unchanged.
- (2026-10-07, T8 closed) Existing ADR-045 bench kernel consumes the same emitGraphFrame/frameRef stream; GPU and WASM paths share it.

## Not yet specified

- Async PBO readback if sync shows in profiles.
- WebGL context-loss: rebuild pump for GraphSim not wired (pre-existing dead path in draw loop).
- Runtime dev kill-switch for GPU sim.

## Out of scope

- Replacing the renderer with cosmos.gl / Sigma.js (external deps, UI rewrite).
- Multi-window / multi-canvas render contexts.
- Changing the look of the graph view (ADR-043 styling stays).

## Tickets

| # | Title | Type | Blocked by |
|---|-------|------|-----------|
| T1 | Repulsion model on GPU: grid vs multipole vs naive | prototype | — |
| T2 | CPU readback cadence contract | grilling | T4 |
| T3 | Software-GPU / capability fallback detection across Win/Linux/macOS | research | T4 |
| T4 | All node state texture format & probe (pos/vel/alpha/pin/mass) | research | — |
| T5 | Physics parameter parity audit (Rust params → GLSL uniforms) | research | — |
| T6 | VaultDb → graph scene bootstrap path (ADR-052 interplay) | research | — |
| T7 | Node/arrow/picking draw shaders: attribute vs texture position source | grilling | T4 |
| T8 | Benchmark fixture & pass/fail gate at 25k/50k on target hardware | task | T1, T4, T9 |
| T9 | Cooling/alpha lifecycle, reheating & drag pinning on GPU | grilling | T5 |
| T10 | Sim-state survival: context loss & mid-session GPU→WASM failover | research | T2, T3 |
| T11 | GraphSim control seam: rAF vs worker, GPU/WASM selection, layering | grilling | T3, T4 |
| T12 | Subset-change semantics (filters, localGraph) for GPU textures | grilling | T4, T9 |
