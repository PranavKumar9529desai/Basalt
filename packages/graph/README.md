# @workspace/graph — WebGL2 graph renderer (ADR-014, ADR-014)

Framework-agnostic **WebGL2** renderer for the Basalt note-link graph. It is
the lowest layer of the graph stack: given a canvas and flat typed-array scene
buffers it draws nodes, edges, and directional arrowheads. It contains **no
React, no host runtime, no business state** — it renders purely from position buffers
(the `packages/` litmus from `AGENTS.md`). The simulation, label overlay,
hover state, and dirty-gating that feed it live one layer up, in
`apps/desktop/src/renderer/features/graph/`.

Exported surface: `GraphRenderer` and the `GraphTransform` type
(`src/index.ts`). Source is split into small modules per ADR-043 (`context.ts`,
`setup.ts`, `buffers.ts`, `render.ts`, `shaders.ts`, `programs.ts`).

## Architecture & input contract

```
crates/basalt-graph            force sim (Rust, native + WASM)
  │  graph-wasm C-ABI          (graph_step, graph_positions_ptr, …)
apps/desktop/src/renderer/features/graph/lib/graphWorker.ts
  │                            Web Worker ticks the sim; posts a Float32Array
  │                            of flat [x0,y0,x1,y1,…] positions per frame
  │                            (double-buffered transferables, zero-alloc)
packages/graph                 THIS package: draws from typed-array buffers
apps/desktop/src/renderer/features/graph  React leaf: scene setup, camera, hover, filters
```

The renderer's input contract is a set of flat typed arrays, each fed by a
setter and uploaded at its own cadence:

| Buffer                 | Setter                         | Cadence                       |
| ---------------------- | ------------------------------ | ----------------------------- |
| Node positions (vec2)  | `setPositions(Float32Array)`   | every sim frame               |
| Node sizes (float)     | `setSizes(Float32Array)`       | on subset rebuild             |
| Node flags (float)     | `setFlags(Float32Array)`       | on hover change (dirty-gated) |
| Node colors (vec3)     | `setColors(Float32Array)`      | on rebuild / theme change     |
| Edge index pairs (u32) | `setEdges(Uint32Array, n)`     | on rebuild                    |
| Edge flags (float)     | `setEdgeFlags(Float32Array)`   | on hover change (dirty-gated) |
| Arrowhead verts (vec2) | `setArrows(Float32Array)`      | on new frame or zoom change   |

The WebGL canvas sits under a transparent Canvas2D label overlay (drawn by the
feature's `lib/labels.ts` at 2× resolution with Obsidian's textAlpha fade and
no overlap culling) and a DOM excerpt tooltip — geometry on the GPU, text on
the 2D layer, the app theme showing through both. Labels are culled to
`O(visible_labels)`, never `O(nodes)`.

## Programs & primitives

Nine GLSL sources in `src/shaders.ts` (`VERT_SCENE`, `FRAG_POINTS`,
`VERT_EDGE`, `VERT_EDGE_TEX`, `FRAG_EDGE`, `VERT_ARROW`, `FRAG_ARROW`,
`VERT_PICK`, `FRAG_PICK`) link into **four programs**; one context always
links exactly four:

| Primitive  | Program                                     | Draw call                                             |
| ---------- | ------------------------------------------- | ----------------------------------------------------- |
| Edges      | `progEdge` (drawn first, under nodes)       | `drawArraysInstanced(TRIANGLES, 0, 6, edgeCount)`     |
| Nodes      | `progScene` (also serves picking)           | `drawArrays(POINTS, 0, nodeCount)`                    |
| Arrowheads | `progArrows`                                | `drawArrays(TRIANGLES, 0, arrowVertCount)`            |
| Picking    | `progPick` (offscreen FBO pass, `pickNode`) | `drawArrays(POINTS, 0, nodeCount)` + 1px `readPixels` |

**Edges are instanced quads, not `gl.LINES`.** Each edge is two triangles
(six vertices) forming a variable-width quad: a static per-vertex `aCorner`
unit quad (shared, `STATIC_DRAW`) scaled to a `max(0.5, uLineSizeMult)` CSS px
width and extruded perpendicular to the edge direction. Per-instance
attributes (`vertexAttribDivisor(1, 1)`):

```
edge VAO:  loc0 aCorner   vec2  per-vertex, corner of unit quad
           loc1 aEdgeNodes  vec2  (nodeA, nodeB) indices — texelFetch path
             or aEndpoints  vec4  world endpoints, CPU-gathered — fallback path
           loc3 aEdgeFlag float  >0.5 when the edge touches the hovered node
           loc4 aFolderEdge float 1 when either endpoint is a folder
```

Node and arrow VAOs stay simple:

```
scene VAO: loc0 aPos vec2 · loc1 aColor vec3 · loc2 aFlag float · loc3 aSize float
           loc4 aAlpha float  per-node type alpha (0.5 unresolved, else 1)
arrow VAO: loc0 aPos vec2
```

The pick program reuses the scene VAO (it reads `aPos` and `aSize` only).

**Edge endpoint path — GPU probe at init.** The edge program is compiled from
one of two vertex shaders, chosen once by a driver probe
(`ProgramSet`, `setup.ts`):

- **texelFetch (default):** edges carry static `(nodeA, nodeB)` index pairs;
  the vertex shader fetches endpoint positions from an **RG32F positions
  texture** (`texelFetch`, core GLSL ES 3.00 — unlike
  `EXT_texture_buffer`, which not every GL backend Basalt ships supports).
  This removes the O(E) per-frame CPU endpoint gather and its ~400KB/frame
  upload: the index buffer is static, and the only per-frame change is the
  positions texture, uploaded from the same array the node path already sends.
- **CPU gather (fallback):** if the driver's compiler rejects `texelFetch` in
  a vertex shader, the renderer falls back to gathering endpoint positions
  into a per-edge `vec4` attribute every frame.

The decision is baked for the context's lifetime (`edgeTexelFetch` flag, read
by the VAO width, the upload path, and the texture binding).

## Buffer upload strategy: `bufferSubData`, not orphaning

Per-frame buffers are uploaded with **`bufferSubData` into grow-only
allocations** — deliberately the opposite of orphaning. `ensureCapacity`
allocates with 1.5× headroom; `gl.bufferData(DYNAMIC_DRAW)` runs only when
the graph outgrows the buffer, so steady-state frames never hit the GPU
allocator (`buffers.ts`). This applies to positions, flags, edge flags, sizes,
arrows, and gather-path edge endpoints.

Static data is `bufferData(STATIC_DRAW)` on rebuild only: colors, the corner
quad, and (texelFetch path) the edge index pairs, which are uploaded once at
`setEdges` and never refreshed.

On the texelFetch path, `setPositions` also refreshes the **RG32F positions
texture** via `texSubImage2D` each frame. The texture layout is padded to a
square-ish width (`w = ⌈√n⌉`, node _i_ at texel `(i % w, i / w)`) so every
vault scale fits below `MAX_TEXTURE_SIZE`; a scratch array padded to texture
dims avoids a per-frame realloc.

## Node rendering & masking

Nodes are `gl.POINTS` whose fragment builds the disc **analytically** from the
point size — no texture. `rPx = max(vSize·uDpr/2, 0.5)` and
`dPx = length(gl_PointCoord − 0.5)·vSize·uDpr`, so
`alpha = clamp(rPx − dPx + 0.5, 0, 1)` gives a 1-device-px antialiased rim at
every size. This is the counterpart of Obsidian's tessellated Pixi circle: a
pre-rendered sprite cannot stay round when it is minified to a 3px node (the
64px texture's only samples land in the solid core, so the glyph degrades into
a soft square), and a sub-texel rim is no rim at all.

Point size is per-node: `gl_PointSize = clamp(aSize·√scale·mult, 0.75, 45) ·
uDpr` (device px; sizes supplied by the feature via `lib/nodeScale.ts`,
degree/tag-count based). The 0.75px floor is only a rasterizer guard — Obsidian
has no minimum, so overview nodes are sub-pixel AA dots, not blobs. The pick
pass adds +6px hit padding and uses the same disc test, so the square quad's
corners never grab hover.

The renderer clears to transparent `(0, 0, 0, 0)` and composites with
premultiplied alpha (`blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`); every fragment
shader outputs `vec4(rgb·a, a)`, so dimmed hover states blend without a dark
halo and the workspace theme shows through the canvas.

## Camera & culling

The camera is `GraphTransform { scale, ox, oy }`; offsets are in CSS pixels:

```
screen_px = world · scale + offset     // CSS px (uResolution passed in CSS px)
clip      = (screen / resolution) · 2 − 1,  then clip.y = −clip.y
```

`uDpr` affects only `gl_PointSize` (device px), keeping the transform in CSS
space on HiDPI. `resize(cssW, cssH, dpr)` sizes the canvas backing store to
`css·dpr` (which resets the viewport); the pick pass sets its own viewport to
the device-size FBO.

**Clip-space frustum culling lives in the vertex shaders** (`shaders.ts`):
vertices whose center projects outside ±(1 + margin) are pushed to a fixed
off-screen position (`CULL_POS = vec4(2, 2, 0, 1)`) so the rasterizer clips
the whole primitive — one vertex-shader invocation, zero fragment work for
off-screen geometry. Nodes cull with a 22px glyph margin; **edges trivial-
reject the whole edge** (both endpoints outside the same hull side), never
single vertices — pushing one vertex of a straddling edge would stretch the
quad toward the pushed corner ("oversized edges flying to the top-right").
The resting frame draws every edge at its full theme alpha and configured width
(Obsidian culls nothing, so the graph at rest is the complete web); only
degenerate edges under 0.6px are rejected. A **live camera gesture** is the one
exception: `setInteracting(true)` lowers `uEdgeKeep` to
`clamp(scale / 0.2, 0.35, 1)` — a deterministic per-instance hash drops the rest
— because at fit zoom a 25k vault is ~180k alpha-blended quads, more fill than
the whole sim step, and nobody reads individual links while the view moves. The
count is 1 again the frame the gesture ends. Arrow triangles are ~10px, always
emit real clip coords (the rasterizer clips them), fade out with
`clamp(2·(scale − 0.3), 0, 1)` — the arrow-only fade Obsidian applies — and take
their hue from the theme's link colour (`setArrowColor`), never a literal.

## Hover / highlight model

Highlighting is data-driven, gated by the `uHasHover` uniform — not a second
draw pass:

- **Node flag** (scene fragment shader): with `uHasHover` set, flag `< 0.5`
  (unrelated nodes) recedes to `a = 0.08`; flag `> 1.5` (the shader's
  "hovered" branch) renders an **accent fill plus a bright ring** hugging the
  node edge (`r > 0.84`); anything between keeps its base color and full
  alpha.
- **Edge flag**: incident edges (flag `> 0.5`) flare to
  `a = clamp(0.3 + 0.15·w, 0.3, 0.6)`, mix 55% toward the accent color, and
  render 1.7× thicker; non-incident edges dim to `a = 0.08`; base edges use
  `a = clamp(0.14 + 0.07·w, 0.14, 0.38)`. There is no per-endpoint directional
  gradient — the whole edge is treated uniformly.

> **Gotcha (feature wiring):** `apps/desktop/src/renderer/features/graph/lib/interactions.ts`
> currently uploads flags as `hovered = 1, neighbor = 2` (comment at
> `interactions.ts:147`). The scene shader's accent+ring branch triggers at
> `flag > 1.5`, so as wired today the accent+ring visually lands on the
> **neighbor** set while the hovered node keeps its base color. The renderer
> contract is shader-side (`shaders.ts` FRAG_POINTS); flag numbering is set by
> the feature layer.

## Hit-testing: GPU picking

Hover hit-testing is **GPU picking** (sigma PICKING_MODE), not a CPU spatial
structure: `pickNode(cssX, cssY)` renders the nodes into an offscreen RGBA8
FBO with the node index (`gl_VertexID`, the draw index) encoded in the
fragment color (index → R/G/B bytes), then `readPixels` a single pixel under
the cursor and decodes it (`render.ts`). O(1) per query, nothing to rebuild
when the camera moves. Details:

- Cleared FBO readback `(0, 0, 0)` → `−1` (miss).
- The pick FBO is recreated when the device-size changes (resize/DPR) —
  reading a stale-size FBO returns wrong pixels after a resize.
- Coordinates are CSS px with the GL bottom-left origin flipped
  (`py = (cssH − cssY) · dpr`).
- Off-screen nodes are culled the same way as the scene pass; the pick
  fragment discards outside the same analytic disc, so hover matches the
  visible glyph; +6px padding makes small nodes forgiving.

## API (`GraphRenderer`)

| Method                                                   | When to call                                          |
| -------------------------------------------------------- | ----------------------------------------------------- |
| `constructor(canvas)`                                    | once; throws if WebGL2 unavailable (`context.ts`)     |
| `needsResourceRebuild()`                                 | each frame — true after GL context restore            |
| `rebuildResources()`                                     | on context restore — recreates GL programs/buffers in place; caller re-uploads buffers + recreates sim |
| `isContextLost()`                                        | each frame — true while the context is lost           |
| `resize(cssW, cssH, dpr)`                                | on layout change; sizes the drawing buffer            |
| `setPositions(Float32Array)`                             | every sim frame (`bufferSubData` + texture refresh)   |
| `setSizes(Float32Array)`                                 | on subset rebuild                                     |
| `setFlags(Float32Array)`                                 | on hover change (dirty-gated)                         |
| `setEdgeFlags(Float32Array)`                             | on hover change (dirty-gated)                         |
| `setColors(Float32Array)`                                | on rebuild / theme change (`STATIC_DRAW`)             |
| `setEdges(Uint32Array, edgeCount)`                       | on rebuild (index pairs once; unique per edge)        |
| `setArrows(Float32Array)`                                | on new sim frame or zoom change                       |
| `setView(GraphTransform)`                                | every frame                                           |
| `setHasHover(bool)` / `setShowArrows(bool)`              | on hover / toggle                                     |
| `setEdgeColor([r,g,b])` / `setHoverColors(accent, ring)` | theme changes (feature `scene.ts`)                    |
| `pickNode(cssX, cssY)`                                   | on pointer move/down — GPU pick, returns index or −1  |
| `render()`                                               | every dirty frame; bails when context lost            |
| `dispose()`                                              | on unmount; deletes GL objects (**no** `loseContext`) |

`render()` issues exactly three draws (instanced edges, then points, then
arrow triangles) and early-returns when `nodeCount === 0`. Context loss is
tracked via canvas `webglcontextlost`/`webglcontextrestored` events
(`ContextTracker`): while lost, `render()` bails; on restore,
`needsResourceRebuild()` turns true and the owning layer calls
`rebuildResources()` — which recreates the program/buffer/frame sets in place
on the restored context and clears the flag — then re-uploads its scene
buffers and recreates any GPU sim (the feature's draw loop does this via
`restoreRendererResources`, without remounting the leaf).
The constructor logs a diagnostic GL probe (`[graph] WebGL2 context probe`) —
a `webgl2` context can be returned even when the driver only accepts GLSL ES
1.00, which makes `#version 300 es` fail with a null info log; the probe
surfaces the truth.

## Performance target

Designed for **≥60fps at ≥25k nodes** (ADR-014 acceptance bar; ADR-014
verifies `graph_step` at 13.70ms per tick @25k, within the 16.6ms frame
budget). Geometry cost is three draw calls regardless of node count, and
clip-space culling stops fragment work off-screen (the zoomed-in 25k case
stops shading everything). Per-frame uploads are `bufferSubData` into reused
allocations — no GPU allocator churn, no orphaning. On the feature side the
rAF loop is dirty-gated: positions upload only when a new sim frame arrived
(identity-compared), flags only when dirty, arrows only when the frame or
zoom scale changed; a settled graph (sim cooled, worker stopped ticking) costs
zero GPU/CPU work.

## Footnotes

- ADR-014 — [graph view architecture](../../docs/adr/spatial-views/0014-graph-view.md): four-tier Rust/WASM/worker/WebGL2 stack, 25k acceptance bar.
- ADR-014 — [graph layout & wasm simulation](../../docs/adr/spatial-views/0014-graph-view.md): C-ABI bridge, double-buffered zero-copy positions, transferable-memory edge cases.
- ADR-043 — [file decomposition](../../docs/adr/ui-layout/0043-workspace-layout.md): 200-line module budget the renderer sources are split to.
- ADR-043 — [desktop-tier performance](../../docs/adr/ui-layout/0043-workspace-layout.md): the 25k-node power-user scale.
