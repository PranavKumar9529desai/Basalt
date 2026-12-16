# Basalt Graph Feature Architecture & Invariants

> **MANDATORY FOR ALL AI AGENTS & CONTRIBUTORS**
> Read this document before editing ANY file in `apps/desktop/src/renderer/features/graph` or `packages/graph`.
> Breaking these invariants degrades graph rendering into corrupt positions, black edges, or driver crashes.

---

## 1. Dual-Engine Architecture (Measured Choice: GPU-First, WASM Fallback)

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
   - **`GraphSim` mirrors the CPU constants and force laws; the CPU is the reference.** The GPU evaluates all incident links from raw positions in one parallel pass; the CPU evaluates predicted endpoints sequentially. Every shared constant is pinned to the Rust source by `packages/graph/tests/sim-params.test.ts`.
   - WebGL2 has no compute shaders, SSBOs or atomics, so the CPU engine's data-dependent quadtree is replaced by a uniform cell hierarchy: 256×256 base cells holding `(mass, sumX, sumY)`, downsampled by 2×2 per level (8 levels), ping-ponged between two texture arrays. Per step: bounds reduction → base grid splat → pyramid downsample → collision field → integrate.
   - `FRAG_SIM_INTEGRATE` descends the hierarchy depth-first per body, accepting a cell as one point mass when `size² < θ²·d²` (θ = 0.9) and refining into its four children otherwise, so every other body is visited exactly once. Springs come from the CSR neighbour list; the 120 u pairwise separation term is an additive field (linear kernel ⇒ exact sum), scaled by the cooling alpha.
   - Bounds are reduced **on the GPU** every step. Do not reintroduce a host-side bounding box: the CPU mirror is throttled to label/drag cadence, and at 25k nodes positions are sampled from VRAM, so a host bbox is never refreshed.
2. **CPU reference: `graph_sim.wasm` (Rust WASM Worker)**:
   - The worker runs the reference Barnes-Hut quadtree and d3-force laws on a background CPU thread, driving the phase-split `graph_step_budgeted` protocol (#491) in time-compensated ~8 ms slices — frames post only when a step completes, so ticked physics is bit-identical to whole-step physics.
   - Positions are uploaded via `renderer.setPositions(positions)` to `this.buffers.positionsTex`.

**Engine choice is measured, not a node-count cutoff** (`lib/engineChoice.ts`, ADR-0140 decision 30). The reference figure [derived] is a ~140 ms GPU step at 25k nodes on an integrated GPU (≈0.0056 ms/node, blocking the main thread for its full duration; single-machine local timing from #496, no paired scorecard). The loader predicts the GPU step from that coefficient against the 16.7 ms frame budget; near the budget it runs one timed probe step on the user's own GPU and falls back to the worker only when the measured step busts the budget. Decisively over budget (the 25k reference case) it goes straight to the budgeted worker. The explicit `basalt_graph_engine` override still wins both ways.

🚫 **NEVER** remove the GPU path, globally prefer the worker, or delete the worker fallback. The measured step budget in `engineChoice.ts` is the one sanctioned selector.

**Runtime gating** (`hooks/use-graph-engine/visibility.ts`, decision 31): leaf visibility (IntersectionObserver + document visibility) gates the sim pump, worker ticks (`pause`/`resume` messages), and repaint — a hidden leaf schedules no rAF frames and the worker stops ticking. Vault refreshes for a hidden leaf defer to the next visible transition (pull-on-visible). Unchanged snapshots short-circuit before decode (`lib/snapshotFreshness.ts`, decision 50): no adjacency rebuild, reseed, or re-cool. Labels enforce per-frame draw/wrap budgets in `lib/labels.ts` (focused + neighbours first). WebGL context loss is recovered in place by the draw loop (`scene.ts` `restoreRendererResources` + `GraphRenderer.rebuildResources()`): GL resources and the GPU sim are rebuilt from the last frame without a leaf remount.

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
   - `themeColors.ts` resolves CSS tokens via computed styles with guaranteed hex fallbacks (`#8a8f9e` for nodes, `#737c94` for edges).
   - Type rides the hue, exactly as Obsidian's `getFillColor()`: note `graph.node`, tag `graph.tag`, attachment `graph.attachment`, unresolved `graph.unresolved` drawn at 0.5 per-node alpha (`color-fill-unresolved` opacity), focused `graph.node-focused`. Every type is a disc, so hue never competes with degree-based size. Type hues apply in every colour mode; only note-like nodes are bucketed by the categorical series.
   - 🚫 **NEVER** feed `color-mix(... var(...))` through the Canvas 2D label path. The resolver rejects `var()` in `fillStyle`, which paints black (`#000000`). Graph ink tokens are plain hex by construction — `graph.edge` and `graph.series-*` are derived per theme in `packages/theme/palette/derive.ts`.

---

## 3. Obsidian Visual & Mathematical Parity Ledger

| Property | Formula / Value | Source in Code |
|---|---|---|
| **Node Radius** | $\text{clamp}(3\sqrt{\text{weight}+1}, 8, 30) \times \text{mult}$ | `nodeScale.ts` & `shaders.ts` |
| **Node Zoom Scale** | drawn diameter $= 2 c \sqrt{\text{scale}} \times \text{mult}$, floor $0.75\text{px}$ | `shaders.ts` `NODE_PSIZE` (Obsidian `circle.scale = c/100 · nodeScale`, `nodeScale = 1/√scale`) |
| **Edge Width** | $\max(0.5, \text{lineSizeMult})$ CSS px — weight never changes thickness | `shaders.ts` `VERT_EDGE` / `VERT_EDGE_TEX` (Obsidian keeps every link at `lineSizeMult` px) |
| **Non-hovered Fade Floor** | $a \times 0.20$ | `shaders.ts` `FRAG_POINTS` (Obsidian $e=0.20$) |
| **Node Fills** | note `graph.node` · tag `graph.tag` · attachment `graph.attachment` · unresolved `graph.unresolved` at 0.5 alpha · focused `graph.node-focused` | `themeColors.ts` `paintFor` (Obsidian `getFillColor`) |
| **Hover Ring** | fill = interactive accent; ring $E = \max(1, \sqrt{\text{scale}})$ CSS px spanning the disc edge outward ($c$ to $c+E$), sprite padded 1 device px for its AA | `shaders.ts` `VERT_SCENE`/`FRAG_POINTS` (Obsidian `lineStyle(E)` at $c + E/2$) |
| **Label Size** | $\text{fontSize} = (14 + c/4)\sqrt{\text{scale}}$, pinned to screen size while hovered and zoomed out | `labels.ts` (Obsidian `getTextStyle` + `a.scale = 1/√scale`) |
| **Label Offset** | $y = \text{nodeY} + (c + 5)\sqrt{\text{scale}} + (\text{isHovered} \,?\, 15 : 0)$ | `labels.ts` (Obsidian `(c + 5)·f`) |
| **Arrow Fade** | $\alpha = \text{clamp}(2(\text{scale} - 0.3), 0, 1)$ — arrows only | `render.ts` (Obsidian ramps `arrow.alpha`, never `line.alpha`) |
| **Force Sliders** | exponential: $c_0(p, 0.01) = (0.01^{1-p} - 0.01)/0.99$ (Obsidian `entry.js:166960`) | `lib/forces.ts` |
| **Centre Gravity** | $c_0(0.52, 0.01) \approx 0.1$ at the default slider (Obsidian's default centre force) | `lib/forces.ts` |
| **Coulomb Repulsion** | $1000 \times (\text{repel} / 10)^3$ — equal to Obsidian's $\text{repel}^3$ up to that constant | `lib/forces.ts` |
| **Spring Rest Length** | $250.0\text{px}$ | `sim.ts` & `params.rs` |
| **Spring Stiffness** | $1.0$ | `sim.ts` & `params.rs` |
| **Center Gravity** | $0.005$ | `sim.ts` & `params.rs` |
| **Alpha Decay** | $0.94$ | `sim.ts` & `force_graph.rs` |

---

## 4. Camera: Obsidian's zoom/pan feel

The camera is one per-frame integrator (`hooks/use-graph-engine/camera.ts`),
ported from Obsidian's `updateZoom` (`entry.js:148639`). Input handlers never
move the view directly; they write an intent and the integrator runs it:

| Rule | Value | Where |
|---|---|---|
| Zoom easing | 15% of the remaining **ratio** per 60 Hz frame (`dt/16.67` normalised) | `camera.ts` `ZOOM_STEP` |
| Settle | within 1% of the target ratio, then snap | `ZOOM_SETTLE_RATIO` |
| Anchor | world point under the anchor is re-derived every frame (`pan = anchor − world·scale`) — no drift | `advanceCamera` |
| Opening camera | scale **1**, layout centre on screen (Obsidian `setScale(1)` + `resetPan`); fitting a 25k vault instead puts every node at 1-3 px and the graph reads as a haze | `camera.ts` `open`, `geometry.ts` `OPEN_SCALE` |
| Wheel | `target ×= 1.5^(−Δ/120)`, deltaMode LINE×40 / PAGE×800; zoom **in** on the pointer, **out** from the canvas centre | `lib/zoom.ts`, `lib/wheelInput.ts` |
| Keyboard | held `+`/`-` = 3%/frame (10% shift), centre-anchored; arrows drive a 1 px/ms (3 px/ms shift) velocity, never a jump | `camera.ts` |
| Pan release | velocity in CSS px/ms, applied then decayed 10%/frame — frame-rate independent glide | `camera.ts`, `lib/interactions.ts` |

Physics yields while a gesture is live (`lastWheelRef` clock), but **not** while
the camera is merely easing: with a 15%/frame ease the flag stays true for ~0.5s
after each notch and would starve the sim. Held keys and a released-pan glide
arm the same clock each frame (they are gestures too), and links are subsampled
only while that clock is live — the resting frame always draws all of them.

---

## 5. Dragging a node

A drag pins one body (`sim.pin`) and reheats every move, so the physics runs
around the pointer. Two things make it feel immediate at 25k:

- the pinned position is written into the sim's **state texture** on each move
  (`sim.setPosition`). The scene samples that texture, not the CPU mirror, and a
  step costs ~140 ms, so without the write the node only moves once per step.
- every way a drag can end (`pointerup`, the pointer leaving the canvas, window
  blur) goes through one `endDrag`: unpin, reheat, clear. A pin that outlives its
  gesture parks that node at the drop point forever and the layout can never
  relax around it again.
