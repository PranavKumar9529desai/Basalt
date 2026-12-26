# Graph view

> **Superseded in part by [ADR-0148](0148-native-graph-session.md), [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), and [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md):**
> graph physics, filtering and layout run in the native `core process` graph
> session (`crates/basalt-graph` + Rayon) with WebGL2 rendering. `graph-wasm`
> and the Web Worker simulation, `graph_sim.wasm`, the `get_graph` bulk
> snapshot path, and `localStorage` `layoutCache` are deleted. The graph leaf
> is a native imperative `BasaltView` mounted through `ViewHost` (no React or
> `LeafPortalHost`). The WebGL2 renderer, no-Canvas2D choice, local graph,
> filters/colour groups, and 60fps-at-25k bar stand as amended by ADR-0148.

- Status: accepted
- Absorbs: ADR-036

The graph is a GPU-rendered, Rust-owned visualization. `basalt-graph` (compiled to WASM as `graph-wasm`) owns the model and force simulation; the simulation runs off the main thread in a Web Worker; positions flow from the wasm module's linear memory (a flat C-ABI pointer) to a WebGL2 renderer as typed arrays, with zero serialization per frame. React never touches per-frame data. Acceptance bar: sustained ≥60fps at ≥25k nodes. No Canvas2D renderer.

Four tiers: (1) model — `crates/basalt-graph` with a Barnes-Hut quadtree for O(n log n) repulsion, velocity-Verlet integration with damping, edge springs, gravity, optional collision; edges come from link extraction reusing the backlink pipeline and the arena + `fuzzy` query paths. (2) bridge — `graph-wasm` C-ABI exports `graph_alloc_edges`, `graph_build`, `graph_step`, `graph_positions_ptr`, `graph_reheat`, `graph_set_position`; a BFS-reordered quadtree arena aligns to CPU cache lines. (3) engine — `packages/graph` is a pure WebGL2 renderer (`gl.POINTS`, `gl.LINES` via `UNSIGNED_INT`, arrowhead triangles), no React/host/business state, renders in an empty page and passes the `packages/` litmus; WebGL2 is the shipped renderer, no WebGPU path. (4) feature — the React view (filter bar `tag:`/`path:`, color groups, local-graph depth, directional arrows, orphans/attachments/text-fade toggles, hover/selection, context menu, click-to-open) registers as a `ViewDescriptor` via `app.views.register({ type: "graph", … })` in `app-shell/registrations.ts`, mounts through `LeafPortalHost`, and pulls its data through the hub (ADR-0139 §2.3). The graph leaf is lazy-loaded out of the startup bundle.

The feature pulls a `get_graph` snapshot (binary IPC bytes decoded with `decodeBinaryGraphSnapshot` into node meta/edges), transfers it to the worker as edges plus node count, and the worker copies edges into wasm memory and ticks from then on. The graph is re-snapshotted on demand — no slice-level paging and no `Channel` streaming. Edges and backlinks live as B-Tree indexed multimap tables in `VaultDb` (`cache.redb`): global edges stream via `get_all_edges` without intermediate in-memory graph objects, and local neighborhoods (`get_local_graph`) resolve without traversing unrelated notes. Build output must compile `basalt-graph` → WASM and bundle the worker (`graph_sim.wasm?init`, vite-plugin-wasm). Physics is Fruchterman-Reingold/ForceAtlas2-style with fixed-timestep damping: dragging imparts momentum, release settles or springs back, pan/zoom carries inertia, and a filter change physically migrates surviving nodes to their new cluster layout instead of hard-cutting. The headline features beyond Obsidian are GPU 60fps at 25k, orphan/unlinked detection and fuzzy node search, tag-frequency/neighbor/property filters with directional edges, and a curated readable default view.

**Invariants:**
- A single `graph_step()` stays within the 16.6ms frame budget at 25k nodes; performance is measured by Criterion benches at 5k and 25k, not by feel.
- WASM SIMD128 (`+simd128`) accelerates the Barnes-Hut repulsion pass; positions are copied into a standalone transfer buffer and posted with transferables — the WASM linear memory buffer is never transferred.
- Worker frames use transferable double-buffering (ping-pong `ArrayBuffer`s): zero per-frame cloning and zero GC churn. `ex.memory.buffer` is re-read every frame because WASM memory growth detaches stale views.
- Warnings/errors are latched and reported once (`{ action: "error" }`) rather than hanging every `await`; a worker init failure degrades the graph to a drawing-less area, never freezes the app. The worker is terminated on React unmount.
- Zero-distance repulsion uses an epsilon guard (`1e-6`), a `max_velocity` clamp, and sunflower (phyllotaxis) seeding so no two nodes start superimposed and a NaN cannot dissolve the graph.
- Quadtree depth is capped (`MAX_DEPTH = 24`); disconnected nodes settle into a stable outer halo via centering gravity.
- WebGL2 uses `UNSIGNED_INT` index buffers (>65,535 endpoints); `webglcontextlost`/`webglcontextrestored` reinitialize shaders and buffers; pin/drag auto-calls `graph_reheat()`.
- Layout positions are remembered per node identity (`layoutCache.ts`), one vault-scoped entry of path → `[x,y]`, merged only within the same topology; a topology change replaces the entry. Both hashes are order-independent: `topology` (node set + undirected edge set) and `key` (topology + subset controls + force params). Only a `key` match opens `settled`; a topology match with a different view still cools fully. `build_graph_snapshot` sorts folder paths, tag nodes and forward-link iteration by string for reproducibility.
- Rebuilds seed from stored positions with fail-closed topology matching and place unplaced nodes at their neighbours' centroid (`layoutSeed.ts`); below 50% coverage the seed is dropped for the reference spiral. Invalid payloads (count mismatch, non-finite coordinates, wrong format version) are ignored; quota failures drop the entry; positions are written only when the sim reports `settled`; `reheat()`/`updateParams()` clear the step budget. The payload is a disposable cache in webview `localStorage` (vault-scoped and pruned), never workspace state in `WorkspaceDb`.
- The layout cache is intentionally exempt from the `localStorage` ban because it must be read synchronously at mount; moving it to `WorkspaceDb` would make the build path async before first frame.
- Node importance counts forward + reverse links; tag nodes are flat (no parent→child tag-tree edges, parent-only prefixes dropped); folder nodes/edges are Basalt-only, excluded from note/tag importance, and size by direct note children. `getSize()` is the circle radius (`3*sqrt(weight+1)`), doubled into the point-sprite diameter and scaled by `sqrt(scale)`.
- Colour roles apply in every mode: tags green, attachments yellow, unresolved faint (50% opacity), hover ring accent; "single" mode only unifies note-like nodes. One `lineSizeMult`-wide line per edge at full alpha; on hover non-touching edges recede to `0.2` and the node's own links switch to accent.
- Labels: one Text per node, no halo, font `14 + size/4`, 300px wrap, raster resolution 2, `textAlpha` fades in from scale 0.5, no overlap culling or cap; hover eases unrelated labels to `0.2` (10% per frame) and pins the highlighted label. Labels show the basename with a final `.md` stripped (attachments keep their extension), tags with `#`.
- Edge LOD: full detail at `scale ≥ 0.2`, below that a deterministic instance-hash subsample down to 35% at reduced width — the same edges per ratio so nothing flickers, hover/drag edges exempt. Frustum culling drops off-screen vertices and sub-pixel lines above 2× zoom. While `alpha` cools, the backing store drops to 0.5 linear (0.25× pixels) and snaps to native on settle; geometry is CSS-pixel based so only sharpness changes.
- Interaction has priority over convergence: `pumpSim` skips a step while the camera is easing or within `WHEEL_IDLE_MS` of the last wheel event (dragging exempt), preserving `alpha`.
- Discrete-GPU preference is split across the process boundary: Rust owns `gpuPreference` in app-scoped `config.json` (single source of truth), the core mirrors it to `userData/gpu-preference.json` on boot and every write, and Electron main applies it via `appendSwitch` before `whenReady()` (`BASALT_GPU` per-launch override, `BASALT_RENDER_NODE` raw pin). No preference means no switches.
- On Linux/Wayland no GPU switches are appended: pinning the dGPU crash-loops the GPU process and Chromium already selects the discrete adapter. Forcing dGPU on Linux is only supported via XWayland, never done silently.
- Per-pass GPU timing is a dev instrument only: `enableGpuTimings()` is inert outside `DEV`/`VITE_BENCH`, brackets the sim and scene passes with `EXT_disjoint_timer_query_webgl2`, discards disjoint samples, and degrades to "unsupported" without the extension. `GraphRenderStats` only measures JS issue cost, not GPU time.

**Rejected — do not reintroduce:**
- Canvas2D / D3.js CPU rendering — the losing path at 10k+ notes.
- WebGPU compute path — WebGL2 is the shipped renderer.
- Binary slice-level paging or `Channel` streaming for the graph — the graph is re-snapshotted on demand.
- Bounded top-up of cooling steps — it freezes a half-relaxed cloud indistinguishable from a layout that never ran and persists it as settled.
- Merging cached positions across a topology change — it replays a stretched, half-relaxed layout on every open.
- A second navigation route or graph plugin API (gated by ADR-011 Phase 5).

**Non-goals:** no new route, no server/cloud graph (local-first only), no plugin API for the graph. A WebGPU compute graph and a spatial-whiteboard mode are deferred.
