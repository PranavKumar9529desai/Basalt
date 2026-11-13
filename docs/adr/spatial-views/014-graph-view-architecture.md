# ADR-014: Graph View Architecture

**Decision (TL;DR):** Graph view: Rust compute + WebGL2 renderer, WASM force sim

**Status:** Accepted (2026-08-29), Extended by ADR-052 (2026-10-06)
**Date:** 2026-08-29
**Supersedes/extends:** ADR-011 (view registry), ADR-013 (moves 3–6), ADR-003 (navigation), ADR-005 (Rust responsibility)
**Extended By:** [ADR-052](../boot-vault/052-vault-indexing-and-acid-cache.md) (Incremental ACID Vault Cache with `redb` & Sub-0.05ms Local Graph Queries)

## Context

Obsidian's Graph View is its most-criticized surface, and the failure is
architectural, not cosmetic. The most-requested improvements from its own
community, and the weaknesses our competitive research surfaced:

- **Performance collapses at scale.** Repeated reports of the graph being
  "extremely slow even after indexed" and "unusable" at 10k–50k notes
  ([Obsidian forum — graph lag](https://forum.obsidian.md/t/graph-view-lag/83244),
  [15k reality check](https://digitalbiztalk.com/article/when-your-obsidian-graph-view-becomes-unusable-a-15k-note-reality-check),
  [reddit](https://www.redditmedia.com/r/ObsidianMD/comments/16hvjiy/fix_for_a_slow_obsidian_graph_view/)).
  Users themselves identified the root cause: **Obsidian's graph is Canvas2D /
  CPU-bound and "by default does not use GPU."** That is the exact weakness to
  beat.
- **"Looks great, but useless."** Recurring sentiment
  ([forum](https://forum.obsidian.md/t/you-all-say-the-graph-is-useless-let-me-show-you-how-to-use-it/116738),
  [Dan Holloran](https://danholloran.me/posts/making-obsidians-graph-view-actually-useful)):
  top ask is _actionable_ value (surface orphans, broken/duplicate links, jump
  to a neighborhood), not a decorative picture.
- **Filters too weak.** Tag-frequency (`tag used in ≥N notes` —
  [forum](https://forum.obsidian.md/t/new-filter-for-graph-view-filter-based-on-tags-frequency/114559)),
  relative/neighbor queries (`note OR neighbor-of` —
  [forum](https://forum.obsidian.md/t/relative-grouping-filter-for-local-graph-view/114906)),
  property-driven queries, and tag-links-as-edges are all community plugins or
  open requests. No edge directionality (links render undirected).
- **Unreadable on first open** — structural files clutter the view; wants
  curated defaults.

### What other apps prove

| App           | Lesson                                                                                                                                                                    | Takeaway                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Logseq**    | Graph DB (DataScript) with queries in a **DB worker thread** so UI stays responsive ([DeepWiki](https://deepwiki.com/logseq/logseq/2-architecture-overview))              | Separate the model/query tier from the render tier; compute off main thread |
| **Tana**      | "Write information, not documents" — nodes/supertags first-class, graph is a query surface ([tana.inc](https://outliner.tana.inc/knowledge-graph))                        | Graph is for navigation, not screensaver                                    |
| **Heptabase** | Infinite **spatial whiteboard** of connected cards as primary metaphor ([review](https://aiindigo.com/blog/heptabase-review-2026-the-visual-brain-for-complex-knowledge)) | Spatial canvas + graph are complementary modes                              |
| **Kinopio**   | Playful node+arrow canvas with tactile motion                                                                                                                             | Physics _feel_ is a feature                                                 |

### What is already built here

- `crates/basalt-graph` owns the graph model: `arena` (`NodeId`,
  `StringArena`), `fuzzy` (node query), and Criterion benches
  (`graph_query`, `arena_growth`, `graph_insert`).
- `crates/basalt-wasm/graph-wasm` already exists as the WASM bridge.
- ADR-013 pre-authorized the graph stack: **move 3** (binary IPC for
  node/edge dumps), **move 4** (WASM force graph in a Web Worker, WebGL render,
  zero React per frame), **move 5** (windowed virtualization), **move 6**
  (channel event streams). This ADR promotes those into a concrete blueprint.

The solved, benchmarked pattern is Rust → WASM graph core + Web Worker graph +
GPU render: `@invariantcontinuum/graph` ("Rust core compiled to WASM… layout
engine inside a Web Worker"), and `hylograph-wasm` reports **3–4× speedup over
D3.js at 10k+ nodes**. We own the crate already.

## Decision

### Governing principle

**The graph view is a GPU-rendered, Rust-owned visualization.** Rust
(`basalt-graph`, compiled to WASM as `graph-wasm`) owns the model and the
force graphulation; the simulation runs off the main thread in a Web Worker;
positions flow from the wasm module's linear memory (a C-ABI pointer) to a
WebGL2 renderer as typed arrays; React never touches per-frame data.

**Acceptance bar (non-negotiable): sustained ≥60fps at ≥25k nodes** on target
hardware — strictly better than Obsidian, which degrades past ~10k notes on
Canvas2D.

### Four tiers (aligned to the four-layer rule)

```
crates/basalt-graph              model + force graph (Rust, native + WASM)
        │  wasm-bindgen (graph-wasm, C-ABI exports)
features/graph/components/GraphWorker.ts
                                 GRAPH WORKER: ticks graph_step(), posts
                                 positions from wasm linear memory each frame
        │  postMessage (transferable typed arrays)
packages/graph                   WEBGL2 RENDERER (pure geometry, no React)
        │  <Graph/> draws from buffers
features/graph                   React view: filters, selection, local graph,
                                 hover/click-to-open; registers via ADR-011
        │  leafRegistry.register({ type: "graph", … })
app-shell/registrations.ts       one-line contribution, no shell surgery
```

1. **Model tier — `crates/basalt-graph` (extend).** Force-simulation module:
   Barnes-Hut quadtree for O(n log n) repulsion, velocity-Verlet integration
   with damping, spring attraction on edges, gravity/centering, optional
   collision. Edge list is built from parser/vault link extraction (reuses the
   backlink pipeline that feeds `get_backlinks`). Reuse the existing arena +
   `fuzzy` query paths.
2. **Bridge tier — `crates/basalt-wasm/graph-wasm` (extend).** Expose graph
   construction and `graph_step()` over a flat **C-ABI** (`graph_alloc_edges`,
   `graph_build`, `graph_step`, `graph_positions_ptr`, `graph_reheat`,
   `graph_set_position`) so a Web Worker can copy edges in and read positions
   back from the wasm linear memory — zero serialization per frame.
3. **Engine tier — `packages/graph` (primitive).** A pure WebGL2 renderer
   (`GraphRenderer`): given a canvas and typed-array scene buffers it draws
   nodes (`gl.POINTS`), edges (`gl.LINES` via `UNSIGNED_INT` index buffer), and
   directional arrowhead triangles. No React, no host, no business state —
   renders in an empty `index.html` given position buffers (passes the
   `packages/` litmus). **Zero React per frame.** No WebGPU path is used;
   WebGL2 is the shipped renderer.
4. **Feature tier — `apps/desktop/src/renderer/features/graph`.** The React view: filter
   bar (`tag:`/`path:` operators), color groups (tag, then folder), local-graph
   mode with depth control, directional arrows, display toggles (orphans /
   attachments / text-fade), hover/selection, context menu, click-to-open.
   Registers via `leafRegistry.register({ type: "graph", … })` in
   `app-shell/registrations.ts` (ADR-011); reads state through
   `useLeafServices()`; opens notes via `services.openNote`. **Never a route**
   (ADR-003). Respects feature rules: ≤2 store files, ≤4 hooks, `index.ts`
   surface.

### Snapshot IPC

The feature pulls `get_graph` (a regular host command) which returns a JSON
snapshot — `GraphSnapshot { node_count, nodes (meta: path, tags, is_attachment,
is_tag, cluster), edges (index pairs), edge_weights }`. The snapshot is built
once and transferred to the worker as an `Uint32Array` of edges plus the node
count; the worker copies the edges into wasm linear memory and ticks from then
on. No binary IPC (`crate::host::ipc::Response` bytes), no slice-level paging, and no
`Channel` streaming are used — the graph is re-snapshotted on demand.

### Physics spec ("real physics")

- **Forces:** Fruchterman-Reingold / ForceAtlas2-style — Barnes-Hut repulsion,
  edge springs, gravity, collision.
- **Integration:** fixed-timestep velocity-Verlet with damping accumulator for
  stability independent of frame rate.
- **Interaction physics:** dragging a node imparts **momentum**; release
  settles or springs back. Pan/zoom carry **inertia**.
- **Animated filter transitions:** when a filter changes the visible set,
  surviving nodes **physically migrate** to their new cluster layout instead of
  hard-cutting. This is the perceived "real" differentiator.

### Feature set beyond Obsidian (the "more powerful" asks)

1. **GPU-rendered, 60fps at 25k nodes** — the headline; Obsidian crawls at 10k.
2. **Queryable graph:** click a node → its neighborhood + **orphan/unlinked-note
   detection**; fuzzy node search (reuse `fuzzy_match`).
3. **Strong filters:** tag-frequency, relative/neighbor (`note OR neighbor-of`),
   property-driven (frontmatter), **directional edges** (arrowheads).
4. **Curated default view** so first open is readable (no structural-file
   clutter).
5. **Modes (stretch):** force graph + optional **spatial whiteboard**
   (Heptabase inspiration) for synthesis.

### Phases (each ships independently)

1. Force-graph module in `basalt-graph` + Criterion benches at 5k and 25k. ✅
2. `graph-wasm` C-ABI bridge + `GraphWorker` (features/graph/components) + WebGL2
   renderer (`packages/graph`); render the full vault graph at 60fps. ✅
3. Registered `graph` leaf (ADR-011) + hover/click-to-open + JSON snapshot
   (`get_graph`). ✅
4. Filters (`tag:`/`path:` operators), local-graph mode + depth, directional
   edges, display toggles (orphans/attachments/text-fade), color groups. ✅
5. Physics polish: drag-pan, node drag with reheat. ⚠️ partial — animated
   filter-transition migrations and inertia pan/zoom not shipped.
6. (Deferred) WebGPU compute graph + spatial whiteboard mode.

### Non-goals

- No new route (ADR-003).
- No Canvas2D renderer — that is Obsidian's losing path.
- No plugin API for the graph (gated by ADR-011 Phase 5).
- No server/cloud graph; local-first only.

## Consequences

- Graph compute leaves the webview; the GPU draws. Matches ADR-005 (Rust bulk
  work) and ADR-013.
- Two locations: `packages/graph` (WebGL2 renderer primitive) and
  `apps/desktop/src/renderer/features/graph` (React feature + `GraphWorker`). Both obey
  layer rules; the graph leaf is lazy-loaded out of the startup bundle.
- Build pipeline must compile `basalt-graph` → WASM and bundle the worker
  (`graph_sim.wasm?init`, vite-plugin-wasm).
- **Risk — worker tooling:** latency-sensitive; mitigated by reusing the
  `graph-wasm` scaffold and the benchmarked `@invariantcontinuum/graph` pattern.
  Edge transfer into wasm memory plus per-frame pointer reads avoid any
  serialization on the hot loop.
- **Risk — worker init failure:** the worker latches the failure and reports
  once (`{ action: "error" }`) instead of hanging every `await`; the graph
  degrades to a drawing-less area rather than freezing the app.
- **Incremental Edge Store & Local Graph (ADR-052):**
  Graph edges and backlinks are maintained as B-Tree indexed multimap tables in
  `VaultDb` (`cache.redb`). Global edges stream directly via `get_all_edges` without
  allocating intermediate in-memory graph objects, and local neighborhood graphs
  (`get_local_graph`) execute in $<0.05\text{ms}$ without traversing unrelated notes.

### Addendum — positions are remembered per node, not re-derived per open

The GPU sim converges on a fixed *step* count, not a fixed time: `alpha` decays
by `ALPHA_DECAY` per `sim.step()` until it crosses `STOP_ALPHA`, and the draw
loop advances **one step per rendered frame**. A cold layout therefore costs
~255 frames regardless of machine speed — 4.4 s at 60 fps but tens of seconds at
single-digit fps, during which every other surface in the window paints at that
same frame rate.

Two things follow, and they are separate:

1. **Positions are remembered by node identity** (`lib/layoutCache.ts`): one
   entry per vault, vault path → `[x, y]`, merged on every save **within the
   same topology** so nodes outside the current subset keep their place; a
   topology change replaces the entry rather than merging positions from
   another graph shape. The entry carries two hashes, and both
   are **order-independent** — the snapshot's node/edge order is not a layout
   input:
   - `topology` — full-graph node set + undirected edge set. Positions settled
     under this topology are a valid warm start for any visible subset of it,
     under any force params.
   - `key` — the topology plus the subset controls (query, local scope, display
     gates) and the force params. Only a `key` match opens at `settled`.
2. **Rebuilds do not throw the layout away** (`lib/layoutSeed.ts`): the subset is
   seeded from stored positions and unplaced nodes start at their placed
   neighbours' centroid. Seeding is **fail-closed**: positions are used only when
   the `topology` matches. A topology mismatch (new note, edge change,
   different vault) ignores the store and starts from the reference spiral —
   merging positions from another graph shape is what replayed a stretched,
   half-relaxed layout on every open. A force change keeps the topology match,
   so it reuses the positions and only the view key forces another cool. An exact `key` match with full coverage
   starts `settled` (zero steps); a topology match with a different view still
   cools **all the way down**, so convergence and the CPU engine agree. A bounded
   top-up (stop after N steps at low alpha) was measured freezing a half-relaxed
   cloud at α≈0.14 that is indistinguishable from a layout that never ran, and
   it persisted that state as settled. Below 50 % coverage the seed is dropped
   entirely and the reference spiral is used.

Determinism invariant: `build_graph_snapshot` sorts folder paths, tag nodes and
forward-link iteration by string (they used to come out of `HashSet`/`HashMap`
in per-process order). The renderer hashes node identity and the undirected edge
set, so this is belt-and-braces, but the snapshot itself is now reproducible
across launches.

Correctness invariants: a payload that fails validation (count mismatch,
non-finite coordinates, other format version) is ignored rather than seeded; a
quota failure drops the entry; positions are only written when the sim reports
`settled`; `reheat()`/`updateParams()` clear the step budget, because those are
explicit requests to run the physics (drag, force sliders).

Store location: this payload is a **disposable computational cache**, not
persisted workspace state — losing it costs exactly one settle, and it never
travels with the vault. It deliberately stays in webview `localStorage` (which
CONVENTIONS §3.4 forbids for workspace state) so the layout is available
synchronously at mount; the payload is vault-scoped and pruned, so it cannot
leak positions between vaults. Moving it to `WorkspaceDb` requires making the
build path async before the first frame and is tracked as a separate
migration.

### Addendum — Obsidian UI parity

The graph follows the recovered Obsidian render model, with one deliberate
addition (folder nodes, below). Where the two used to differ, the recovered
code is the reference:

- **Size.** Obsidian's `getSize()` is the circle **radius** (8–30,
  `3*sqrt(weight+1)`). `computeNodeSize` keeps that law and the vertex shader
  doubles it into the point-sprite diameter, scaled by `sqrt(scale)` like
  `getSize() * nodeScale`.
- **Importance.** Obsidian sizes a node by `getRelated().length` (forward +
  reverse links). Notes therefore count their tag links, tags count the notes
  carrying them, and unresolved ghosts count the notes linking to them. Tag
  nodes are **flat** — the snapshot no longer emits the parent→child tag-tree
  edges Obsidian does not have, and parent-only tag prefixes are dropped.
  Folder edges and folder nodes are Basalt-only; they are excluded from
  note/tag importance, and a folder sizes by its direct note children.
- **Colour.** Obsidian's type roles apply in every mode: tags use the green
  tag role, attachments the yellow role, unresolved links the faint role
  (composited at 50% over the canvas, matching Obsidian's opacity), and the
  hover ring uses the focused/accent role. The "single" color mode only
  unifies note-like nodes.
- **Links.** One `lineSizeMult`-wide line per edge (weight does not change
  thickness) at full line alpha; on hover only the edges **not** touching the
  highlighted node recede to `0.2`, while its own links switch to the accent.
- **Labels.** One Text per node, no halo. Font `14 + size/4`, the recovered
  font stack, 300 px wrap, rasterized at resolution 2. `textAlpha` fades labels
  in from scale 0.5; there is no overlap culling or label cap — density comes
  from the fade, and a node's label is culled only when its 600×200 downward
  box misses the viewport. On hover unrelated labels ease to the `0.2` floor
  (10% per frame, like `t$`), while the highlighted node's label is pinned,
  eased 15 px down, alpha 1; the vertical offset always uses
  `(size + 5) * sqrt(scale)`, only the Text scale pins. Labels show the basename
  with a final `.md` stripped (attachments keep their extension); tags render
  with `#`.

The kept divergence is **folder nodes**: Obsidian's graph has no folder type.
They remain for Basalt's file-tree navigation, use the note treatment, and do
not affect note or tag sizing.

### Addendum — edge LOD and layout-time resolution

At fit zoom a 25k vault puts ~180k alpha-blended quads on screen. Measured on
the iGPU, `scene.edges` alone cost 22.2 ms/frame — four times the entire
simulation step (5.7 ms). Two render-only levers, no physics change:

- **Edge LOD** (`render.ts` `edgeKeepForScale`/`edgeWidthForScale`, shader
  `uEdgeKeep`/`uEdgeWidthMult`): full detail at `scale ≥ 0.2`; below that a
  deterministic instance-hash subsample (down to 35 %) at reduced width. The
  hash keeps the *same* edges per ratio, so nothing flickers while zooming, and
  hover/drag edges are exempt.
- **Layout-time resolution** (`FrameRenderer.setResolutionScale`, driven from
  `draw.ts`): while `alpha` is cooling, the backing store drops to 0.5 linear
  (0.25 × pixels) and snaps back to native the frame the sim settles. Geometry
  is CSS-pixel based, so only sharpness changes, never the view.

Measured at a 1519×1088 backing store, cold 25k layout: passes 26.5 ms →
11.6 ms, frame gap 29 ms → 16.7 ms (34 → 60 fps), convergence ~5 s, native
resolution restored on settle.

### Addendum — discrete-GPU preference is split across the process boundary

On Wayland, Chromium's surface factory refuses ANGLE's Vulkan backend
(`wayland_surface_factory.cc:249`) and NVIDIA's ANGLE path prefers Vulkan, so
pinning the dGPU crash-loops the GPU process (chromium 556278702). The only
working shape is "pick the NVIDIA render node **and** force ANGLE's GL backend",
with a one-shot fallback to the platform default if the GPU process still dies.

Where each half lives is forced by boot order:

- **Rust owns the value** — `gpuPreference` is an app-scoped setting in
  `config.json` (settings UI → `set_setting`). Single source of truth.
- **The core mirrors it** into `userData/gpu-preference.json`
  (`core::gpu_preference`), on boot and on every write. The host passes its
  userData path as `BASALT_USER_DATA_DIR` when it forks the core.
- **Electron main applies it** (`main/gpuPreference.ts`): the GPU process is
  created before the core process exists, so only `appendSwitch` before
  `whenReady()` can reach Chromium. Main never persists anything; `BASALT_GPU`
  stays as a per-launch override and `BASALT_RENDER_NODE` as the raw pin.

Defaults are untouched: no preference ⇒ no switches, so the platform decides per
machine, which is what current Electron apps ship.

**Measured on the hybrid Wayland box (RTX 2050 + Alder Lake iGPU), which
invalidated the obvious plan:** with no switches Chromium already selects the
discrete adapter (`app.getGPUInfo('complete')` → `vendor=0x10de`, 0 Vulkan
errors, stable). Pinning `render-node-override=/dev/dri/renderD128` together with
`use-gl=angle` + `use-angle=gl` still trips
`wayland_surface_factory.cc:249 '…not compatible with Vulkan'` and the window
dies with `Gdk-Message: Error reading events from display: Broken pipe` — after
the 15 s survival window, so it fails late and silently. Therefore the Linux
branch appends **no switches**: it reports the active adapter and leaves the
choice to Chromium. The only supported way to force the dGPU on Linux remains
XWayland (`--ozone-platform=x11`), which is a larger decision than a preference
toggle and is not taken silently.

### Addendum — per-pass GPU timing is a dev instrument

`GraphRenderStats` measures only the JS cost of *issuing* GL calls, which cannot
attribute a frame (enqueueing a 25k-instance draw costs microseconds while the
GPU rasterizes for tens of milliseconds). `GraphRenderer.enableGpuTimings()`
(inert outside `DEV`/`VITE_BENCH`) brackets `sim.bounds`, `sim.cells`,
`sim.pyramid`, `sim.collide`, `sim.integrate`, `scene.edges`, `scene.nodes` and
`scene.arrows` with `EXT_disjoint_timer_query_webgl2`, harvests the results a few
frames later, and exposes rolling averages through
`graphBenchHandle().gpuTimings()`. Disjoint events discard the samples; without
the extension the probe degrades to "unsupported" and costs one lookup.

Interaction has priority over convergence: `pumpSim` skips the step while the
camera is easing or within `WHEEL_IDLE_MS` of the last wheel event (dragging
exempt), because one step costs as much GPU time as a whole scene frame at 25k
and would otherwise be paid by the gesture's own frames. Positions already live
in the sim texture and the camera is a shader uniform, so pan/zoom/hover are
unaffected; `alpha` is preserved, so convergence resumes mid-layout.

## Verification

- **Criterion benches** in `crates/basalt-graph/benches`: `graph_step` time at 5k
  and 25k fixtures must stay within a 60fps budget (≤16.6ms graph + post per
  frame). 25k tier required (AGENTS.md rule).
- **Browser FPS harness:** render the full 25k vault graph; measure sustained
  frame time. Target ≥60fps; cite Obsidian's lag reports as the comparison
  baseline.
- `bun run lint && bunx tsc --noEmit` after any implementation step (AGENTS.md §7).
