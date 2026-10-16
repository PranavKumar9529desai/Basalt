# Basalt Graph Feature Architecture & Invariants

> **MANDATORY FOR ALL AI AGENTS & CONTRIBUTORS**
> Read this document before editing ANY file in `apps/tauri/src/features/graph` or `packages/graph`.
> Breaking these invariants degrades graph rendering into corrupt positions, black edges, or driver crashes.

---

## 1. Dual-Engine Architecture (GPU Primary, WASM Fallback)

The graph layout computation has two engines designed as a runtime fallback pair:

```
                          ┌────────────────────────┐
                          │   use-graph-engine     │
                          └───────────┬────────────┘
                                      │
                   Can GPU do float textures/blending?
                     (GraphSim.isSupported(gl))
                                     / \
                               YES  /   \  NO (Software rasterizer / VM)
                                   /     \
    ┌─────────────────────────────▼─┐   ┌─▼───────────────────────────┐
    │  PRIMARY: GraphSim (GPU)      │   │  FALLBACK: Rust WASM Worker │
    │  - packages/graph/.../sim.ts  │   │  - crates/basalt-graph      │
    │  - 100% on GPU in shaders     │   │  - graph_sim.wasm in worker │
    │  - Stored in simTexture (VRAM)│   │  - Uploads to positionsTex  │
    └─────────────────────────────┬─┘   └─┬───────────────────────────┘
                                  │       │
                                  ▼       ▼
                       ┌─────────────────────────────┐
                       │    GraphRenderer (WebGL2)   │
                       │    - Packages/graph/renderer│
                       │    - Single GPU draw call   │
                       └─────────────────────────────┘
```

1. **Primary: `GraphSim` (GPU Fragment Simulation)**:
   - When WebGL2 supports `EXT_color_buffer_float` and `EXT_float_blend`, `renderer.createSim()` returns a `GraphSim` instance.
   - All physics (Coulomb repulsion, Hooke springs, center gravity) run in GPU fragment passes (`FRAG_SIM_FIELD`, `FRAG_SIM_INTEGRATE`). Positions live directly in GPU VRAM (`simTexture`).
2. **Fallback: `graph_sim.wasm` (Rust WASM Worker)**:
   - When float textures are unsupported or in fallback environments, the Rust WASM worker runs the identical Barnes-Hut quadtree algorithm on a background CPU thread.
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

All constants match the recovered Obsidian bundle (`/home/pranav/Projects/obsidian-bundle-recovered/graph-view/graph-view.js`):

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
