# Basalt Graph Feature Architecture & Invariants

> **MANDATORY FOR ALL AI AGENTS & CONTRIBUTORS**
> Read this document before editing ANY file in `apps/desktop/src/renderer/features/graph` or `packages/graph`.
> Breaking these invariants degrades graph rendering into corrupt positions, black edges, or driver crashes.

---

## 1. Dual-Engine Architecture (GPU Primary, WASM Fallback)

The graph layout computation has two engines designed as a runtime fallback pair:

```mermaid
flowchart TD
    Engine[use-graph-engine] --> Probe{GraphSim.isSupported}
    Probe -->|Yes| Primary[PRIMARY: GraphSim on GPU]
    Probe -->|No| Fallback[FALLBACK: Rust WASM Worker]
    Primary -->|simTexture| Renderer[GraphRenderer WebGL2]
    Fallback -->|positionsTex| Renderer
```

1. **Primary: `GraphSim` (GPU Barnes-Hut on a cell hierarchy)**:
   - When WebGL2 supports `EXT_color_buffer_float` and `EXT_float_blend`, `renderer.createSim()` returns a `GraphSim` instance.
   - **`GraphSim` is a port of `basalt_graph::ForceGraph`, not a second physics model.** Same forces, same constants, same order of operations, same seed, same stopping rule. Every constant is pinned to the Rust source by `packages/graph/tests/sim-params.test.ts` — retuning one engine without the other fails that test.
   - WebGL2 has no compute shaders, SSBOs or atomics, so the CPU engine's data-dependent quadtree is replaced by a uniform cell hierarchy: 256×256 base cells holding `(mass, sumX, sumY)`, downsampled by 2×2 per level (8 levels), ping-ponged between two texture arrays. Per step: bounds reduction → base grid splat → pyramid downsample → collision field → integrate.
   - `FRAG_SIM_INTEGRATE` descends the hierarchy depth-first per body, accepting a cell as one point mass when `size² < θ²·d²` (θ = 0.9) and refining into its four children otherwise, so every other body is visited exactly once. Springs come from the CSR neighbour list and the 60 u separation term is an additive field (linear kernel ⇒ exact sum).
   - Bounds are reduced **on the GPU** every step. Do not reintroduce a host-side bounding box: the CPU mirror is throttled to label/drag cadence, and at 25k nodes positions are sampled from VRAM, so a host bbox is never refreshed.
   - Measured parity against the worker (600 / 5k / 25k nodes, radius percentiles r50/r95/rmax): −3.0/+2.3/+0.1 %, −1.9/+0.9/−0.1 %, −2.1/+0.9/+0.0 %. Cost at 25k: 0.12 ms/step on an Intel UHD 620, versus 31 ms/step for the worker.
2. **Fallback: `graph_sim.wasm` (Rust WASM Worker)**:
   - When float textures are unsupported or in fallback environments, the Rust WASM worker runs the reference Barnes-Hut quadtree on a background CPU thread.
   - Positions are uploaded via `renderer.setPositions(positions)` to `this.buffers.positionsTex`.

🚫 **NEVER** disable `renderer.createSim()` to "prefer" the worker, or delete the worker fallback. Both engines MUST remain supported.

---

## 2. WebGL2 Hardware Invariants (`packages/graph`)

1. **`uPositions` & `uPositionsW` Texture Binding Contract**:
   `VERT_SCENE_TEX` and `VERT_EDGE_TEX` sample node positions via `texelFetch(uPositions, ivec2(id % w, id / w), 0)`.
   - In **both** primary and fallback paths, `render.ts` MUST resolve:
     ```typescript
     const activePosTex = this.buffers.simTexture ?? this.buffers.positionsTex;
     const activeWidth = this.buffers.simSource ? this.buffers.simTextureW : this.buffers.positionsTexW;
     ```
   - 🚫 **NEVER** leave `uPositionsW = 0`. Division by zero in GLSL (`id % 0`) corrupts node rendering across all drivers.

2. **Colors & CSS Custom Properties**:
   - WebGL uniforms expect raw floating-point RGB triples `[r, g, b]` in `0.0..1.0`.
   - `themeColors.ts` resolves CSS tokens via computed styles with guaranteed hex fallbacks (`#8a8f9e` for nodes, `#64748b` for edges).
   - 🚫 **NEVER** set `--sat-graph-edge` to CSS `color-mix()` containing `var()`. The HTML5 Canvas 2D resolver rejects `var()` in `fillStyle`, which causes edges to render pitch black (`#000000`).

---

## 3. Obsidian Visual & Mathematical Parity Ledger

| Property | Formula / Value | Source in Code |
|---|---|---|
| **Node Radius** | $\text{clamp}(3\sqrt{\text{weight}+1}, 8, 30) \times \text{mult}$ | `nodeScale.ts` & `shaders.ts` |
| **Node Zoom Scale** | $\text{inversesqrt}(\text{scale})$ with floor $2.5\text{px}$ | `shaders.ts` (keeps nodes legible when zoomed out) |
| **Edge Width** | $\max(1.0, \text{clamp}(1.0 + 0.35 \times \text{weight}, 1.0, 2.4) \times \text{mult} \times \text{dpr})$ | `shaders.ts` |
| **Non-hovered Fade Floor** | $a \times 0.20$ | `shaders.ts:91` (Obsidian $e=0.20$) |
| **Hover Ring** | $r > 0.82 \to \text{uRing}$, else $\text{uAccent}$ | `shaders.ts:95` |
| **Label Offset** | $y = \text{nodeY} + \text{screenRadius} + 5 + (\text{isHovered} \,?\, 15 : 0)$ | `labels.ts:94` |
| **Coulomb Repulsion** | $1000 \times (\text{repel} / 10)^3$ | `sim.ts` & `force_graph.rs` |
| **Spring Rest Length** | $250.0\text{px}$ | `sim.ts` & `params.rs` |
| **Spring Stiffness** | $1.0$ | `sim.ts` & `params.rs` |
| **Center Gravity** | $0.005$ | `sim.ts` & `params.rs` |
| **Alpha Decay** | $0.94$ | `sim.ts` & `force_graph.rs` |
