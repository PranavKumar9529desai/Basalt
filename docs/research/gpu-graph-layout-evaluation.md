# GPU Graph Layout Evaluation: WebGPU compute vs Basalt's Rust/WASM worker

**Date:** 2026-09-25  
**Scope:** Barnes-Hut physics in `basalt-graph`, the `graph-wasm` bridge, the graph Web Worker, the WebGL2 renderer, and the evidence needed before moving physics to GPU compute. This is a research note, not an implementation plan or a new benchmark result.

**Reading rule:** “Verified repository fact” means the cited source or code establishes it. “External claim” means a cited specification, vendor document, paper, or project makes the statement but Basalt has not reproduced it. “Inference/recommendation” means a conclusion or proposed next step that follows from evidence and is not itself a measurement.

## Executive decision

**Do not cut Basalt over to GPU compute yet. Keep Rust/WASM in a Web Worker as the default, and run a bounded WebGPU experiment only after phase attribution and an end-to-end benchmark.** WebGPU is a technically valid compute API, and a GPU implementation is plausible, but the repository does not currently establish that GPU compute will improve Basalt's user-visible graph performance. The strongest current evidence points to a measurement decision, not an architecture decision.

The important correction is that Basalt is **not** currently using the naive $O(n^2)$ force loop that the vibe comparison appears to target. `ForceGraph::step()` rebuilds a Barnes-Hut quadtree, traverses it, applies springs, and integrates on every tick. The native Criterion result recorded in `docs/performance-baseline.md` is **13.70 ms for a 25,000-node step** (the documented gate is 16.6 ms). That is a real signal that the CPU path is close to the frame budget, but it is not evidence that the tree build, force walk, worker scheduling, transfer, rendering, and interaction costs fit together at 60 FPS.

**Inference/recommendation:** A GPU design could win by parallelising per-body work and by keeping positions on the GPU. It could also lose because a per-step spatial tree build/update, irregular tree traversal, readback, and synchronization move cost rather than remove it. **Verified repository facts:** The current repository has no phase split for the 13.70 ms step, no sustained active-simulation FPS measurement, and no WebGPU adapter/device/browser matrix. **Inference/recommendation:** Therefore the defensible decision is:

1. **Ship and retain the current CPU/WASM path** as the compatibility baseline and default.
2. **Instrument first:** time tree build, Barnes-Hut walk, springs/integration, worker-to-main transfer, renderer upload/draw, and readback/paint separately on the real 25k fixture.
3. **Prototype GPU compute behind an explicit feature gate**, using the same graph, parameters, initial state, quality target, and interaction semantics as the CPU path.
4. **Only consider a default GPU path** if it beats the CPU path on sustained active simulation and interaction latency across the supported device matrix, with no unacceptable layout-quality regression.

A GPU renderer or GPU-to-renderer integration is a separate, larger decision. WebGPU compute buffers cannot be assumed to be directly consumable by the existing WebGL2 renderer; retaining WebGL2 will require GPU-to-CPU readback, while avoiding that readback likely requires a WebGPU renderer.

## What is verified in this repository

These are repository facts, not external claims.

### Current Basalt physics and worker pipeline

- `crates/basalt-graph/src/graph_layout/force_graph.rs` stores flat `f32` positions, velocities, masses, and acceleration scratch state. `step()` performs, in order: quadtree build, force computation, integration, and alpha cooling.
- The force pass is already Barnes-Hut. It traverses the tree from every node, then adds one spring contribution per edge, gravity, and mass-scaled acceleration. The default opening parameter is `theta = 2.0` in `params.rs`; this is intentionally more approximate/faster than the vibe README's documented `theta = 0.8` example.
- `quadtree.rs` is an arena quadtree. It is rebuilt from current positions on every step, then recursively BFS-reordered. The comments explicitly identify rebuild and cache-friendly traversal as performance-sensitive. Its `MAX_DEPTH` is 24 and bodies that remain clustered at the depth cap are aggregated.
- The native `graph_step` Criterion benchmark uses synthetic graphs at 1k, 5k, and 25k nodes, including a tagged variant, warms 20 steps, and measures repeated `ForceGraph::step()` calls. The recorded baseline is 13.70 ms at 25k. It does not report tree-build versus force-walk versus spring/integration timing, and it is not a browser/WASM measurement.
- `crates/basalt-wasm/graph-wasm/src/lib.rs` exposes flat C-ABI functions for graph construction, stepping, positions, alpha, reheat, and setting one node's position. The worker owns the WASM instance and reads its linear-memory pointer after each step.
- `apps/tauri/src/features/graph/lib/graphWorker.ts` calls `graph_step()` synchronously in a worker, copies the positions into a reusable transferable `ArrayBuffer`, posts a frame, and schedules the next tick with `setTimeout(tick, 1000 / 60)`. It stops when alpha is at or below 0.03. A pin sets one position, zeroes its velocity, reheats, and restarts the loop. A recycle message returns the previous frame buffer to the worker pool.
- The worker protocol has no back-pressure, cancellation, or “GPU compute in flight” state. Each posted frame is therefore a snapshot of the worker's state, not a shared buffer with the renderer.

### Current renderer and interaction pipeline

- `packages/graph` is a WebGL2 renderer, not a compute renderer. It has three ordinary draw calls for edges, nodes, and arrowheads, plus a GPU-picking pass that renders node IDs and calls `readPixels` for a one-pixel hit test.
- Positions are uploaded with `bufferSubData` into grow-only buffers. On the default edge path, the same positions are also uploaded to an `RG32F` texture used by the vertex shader to fetch edge endpoints. This avoids a per-edge CPU endpoint gather, but it does not remove the per-frame position upload.
- The feature draw loop is dirty-gated: a settled graph does no render work; a new simulation frame uploads positions; camera-only frames re-render without re-uploading positions; arrow geometry is rebuilt only when positions or zoom change.
- Node drag is a main-thread interaction. The interaction layer dispatches a pin message to the worker; the benchmark waits for the next posted simulation frame. The graph benchmark's measured `drag` row therefore includes a worker round trip and a simulation tick, not just input dispatch.
- WebGL context acquisition throws if `webgl2` is unavailable. The renderer has a driver probe and a texel-fetch-to-CPU-gather fallback for one edge shader path. It has WebGL context-loss tracking, but no WebGPU device-loss or compute fallback.

### Current measurement facts and gaps

- `docs/performance-baseline.md` records graph interaction rows from a production benchmark binary: 25k graph cold open 607 ms; worst paint p95 pan 81 ms, zoom 73 ms, drag 101 ms, settle 34 ms. These are interaction/cold-open measurements, not a sustained active-physics FPS result.
- The graph benchmark has useful real paths: cold open waits for the first worker frame and first paint; pan/zoom dispatch real pointer/wheel events; drag performs GPU pick, pin dispatch, and waits for the next frame; settle waits for alpha <= 0.03. It records renderer `edgeMs`, `nodeMs`, `arrowMs`, and `totalMs`, but those values are `performance.now()` intervals around JavaScript WebGL draw calls. They are not GPU completion times.
- The current renderer timing does not timestamp the `bufferSubData` work, the positions texture upload, the FBO/readback completion, or the actual present. The trace file has drag pick/dispatch/round-trip fields, but no worker-internal `graph_step` or quadtree phase fields.
- The WASM verifier checks that synthetic and real-graph positions are finite and moving. It does not report step time, memory bandwidth, tree depth, frame rate, or a browser end-to-end result.
- Consequently, the following are **not established** by this repository: sustained 60 FPS while physics is active at 25k; the share of the 13.70 ms native step spent building the tree; the browser/WASM step time; GPU readback cost; energy use; behavior on integrated/software/unsupported adapters; or quality parity at matched `theta`.

## External evidence and claims

### WebGL2 compute is not a shipped general-compute path

The Khronos WebGL 2.0 Compute specification is an editor's draft, not the core WebGL 2.0 specification. Its own abstract says the WebGL working group halted further expansion and focused on WebGPU; it says the document is obsolete, a draft, and implementations based on it may not be shipped. The core WebGL 2.0 API is a rendering context and does not provide a general compute pipeline for this application. Therefore allegation (1), “WebGL2 cannot perform general compute,” is **verified in the practical standards sense**: WebGL2 cannot be used as a portable, shipped WebGPU-style compute API. It does not mean a driver can never expose a private/non-standard extension; such an extension would not be a portable Basalt dependency.

Primary source: [Khronos WebGL 2.0 Compute draft](https://www.khronos.org/registry/webgl/specs/latest/2.0-compute/) and [Khronos WebGL specifications](https://registry.khronos.org/webgl/specs/latest).

### WebGPU supplies compute, storage buffers, and explicit queue timelines

The WebGPU specification exposes compute pipelines, storage-buffer bindings, queue writes, command submission, and `GPUQueue.onSubmittedWorkDone()`. `GPUBuffer.mapAsync()` is asynchronous and resolves only after the buffer is no longer used by queued GPU work. The spec's promise-ordering section guarantees ordering only for successive `onSubmittedWorkDone()` calls and for a `mapAsync()` called before a later `onSubmittedWorkDone()` on the same device/queue; applications must not infer arbitrary ordering between unrelated promises.

This is enough to express a compute pipeline, but it makes synchronization explicit. A drag cannot be implemented by assuming a CPU write is immediately visible to a running dispatch and that a GPU result is immediately readable. Queue submission order, completion, mapping, and renderer consumption need separate design and measurement.

The specification's limits table includes a 128 MiB maximum storage-buffer binding size, a 256 MiB maximum buffer size, 16,384 bytes of workgroup storage, 256 maximum invocations per workgroup (with 128 shown as the baseline column), and 65,535 workgroups per dispatch dimension. An implementation exposes its actual supported limits through `adapter.limits` and `device.limits`; applications must request only supported values. These limits are not a promise that a tree plus all graph state fits or performs well on every adapter.

Primary source: [WebGPU specification, including synchronization and limits](https://gpuweb.github.io/gpuweb/) and [WGSL specification](https://gpuweb.github.io/gpuweb/wgsl.html). The [WebGPU correspondence reference](https://gpuweb.github.io/gpuweb/correspondence/) explains how the limits relate to Vulkan, Metal, and D3D12.

### WebGPU availability is real but not uniform

The official web.dev browser update (25 November 2025) reports WebGPU support across Chrome/Edge, Firefox, and Safari, but its platform matrix still has gaps: Chromium support depends on OS/GPU; Linux and expanded platform support were in progress; Firefox support was listed for Windows and later Apple Silicon/macOS, with other platforms in progress; Safari support was listed for the Tahoe/iOS/iPadOS/visionOS 26 family. MDN still labels WebGPU “Limited availability,” requires a secure context, and documents both `navigator.gpu` and `WorkerNavigator.gpu`.

This matters for Basalt because a Tauri webview is not automatically identical to a top-level browser installation, and a supported API can still return no adapter/device, lose a device, or expose lower limits. The current Web Worker/WASM path remains the correct compatibility floor.

Primary sources: [web.dev: WebGPU is now supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers), [MDN WebGPU API](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API), and [MDN GPU.requestAdapter](https://developer.mozilla.org/en-US/docs/Web/API/GPU/requestAdapter).

### GPU precision and determinism are not established

The WebGPU specification explicitly says that invalid floating-point values are subject to the accuracy of the GPU's IEEE-754 implementation. It does not promise bit-for-bit identical results across vendors, drivers, shader backends, or CPU/GPU paths. The specification's promise-ordering rules concern API promises, not numerical reproducibility. A Barnes-Hut implementation can also change the order in which tree contributions are accumulated, and a GPU implementation may use different reduction/tree traversal strategies.

This is not proof that a particular WGSL kernel is non-deterministic. It means Basalt must not assume CPU/GPU bitwise determinism. The safe contract is visual/behavioral equivalence within an explicit tolerance, with a CPU fallback preserving exact current behavior. If a layout is persisted or shared, define whether it is a seed/state snapshot or a canonical result; do not silently switch algorithms and assume exact equality.

Primary source: [WebGPU specification, invalid floating-point data and timing/precision notes](https://gpuweb.github.io/gpuweb/). For a concrete GPU implementation trade-off, Chrome documents optional timestamp queries and their quantized/limited nature; timestamp queries are useful telemetry, not a determinism mechanism: [Chrome WebGPU 120 timestamp-query quantization](https://developer.chrome.com/blog/new-in-webgpu-120) and [Chrome WebGPU 121 compute/render timestamp queries](https://developer.chrome.com/blog/new-in-webgpu-121).

### GPU Barnes-Hut is established in other problem shapes, not in this repository

Lukat, Banerjee, and the FLASH4 paper _A GPU accelerated Barnes-Hut Tree Code for FLASH4_ report a CUDA implementation that performs tree walks and tree builds on the GPU and reports more than a factor-of-20 gravity-module improvement in its setup. It also shows the complexity of real GPU Barnes-Hut: data collection, domain decomposition, pruning/local essential trees, communication, and tree-work load balance. The result is astrophysical gravity on adaptive meshes, not a WebGPU note graph with WebGL rendering, so it supports feasibility, not a Basalt speedup.

Primary source: [arXiv:1509.07370v2, _A GPU accelerated Barnes-Hut Tree Code for FLASH4_](https://arxiv.org/html/1509.07370v2).

## Investigation of the alleged blockers

| Alleged blocker                                             | Finding                                                                                                        | Confidence | Evidence / consequence                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. WebGL2 cannot perform general compute                    | **Verified blocker to using WebGL2 as the compute API.** WebGL2 remains usable for Basalt's current rendering. |       High | Khronos marks its WebGL 2.0 Compute draft obsolete and says implementations may not ship. A WebGPU compute path requires WebGPU or a non-portable extension, so the latter is not an acceptable fallback.                                                                                                                    |
| 2. Spatial-tree build/update remains a bottleneck           | **Plausible and unresolved; not proven as Basalt's current dominant phase.**                                   |     Medium | Basalt rebuilds and BFS-reorders the quadtree every step. Native 13.70 ms is one aggregate number with no phase split. A GPU force kernel that consumes a CPU-built tree would still pay tree build, upload, and possibly readback. A fully GPU tree is a separate algorithm and must be benchmarked.                        |
| 3. Drag/pin/reheat synchronization                          | **Solvable but materially different from the current message protocol.**                                       |       High | Current pin is a worker message and the next frame is observed asynchronously. WebGPU requires queue writes, command ordering, completion/mapping, and a renderer handoff. A stale or reordered pin can make the dragged node jump; a readback every frame can erase the benefit.                                            |
| 4. CPU/GPU determinism and fallback switching               | **No bitwise parity guarantee; runtime fallback is required.**                                                 |       High | WebGPU does not promise cross-device bitwise numerical results. Device loss, no adapter, unsupported features, and lower limits are normal failure modes. Use a feature gate, bounded initialization, telemetry, and CPU fallback; do not switch algorithms in the middle of an interaction without an explicit state reset. |
| 5. Current Basalt measurement gaps and realistic hypotheses | **Measurement gap verified; bottleneck attribution not established.**                                          |       High | Current docs have native aggregate step time and interaction/cold-open rows, but no active FPS, WASM step distribution, tree phase split, GPU timing, or device matrix. Hypotheses below must be tested, not treated as facts.                                                                                               |

## Realistic Basalt bottleneck hypotheses

1. **Quadtree construction and BFS reorder.** The source explicitly rebuilds the tree every tick and then copies/reorders nodes for traversal locality. A dense or highly skewed graph can create deep trees and many arena nodes. This is the first phase to measure, not a proven winner for GPU.
2. **Irregular Barnes-Hut traversal.** Per-node walks have divergent work and pointer/child-index access. A simple one-invocation-per-node GPU kernel can suffer from load imbalance and memory latency even when arithmetic is parallel.
3. **Worker scheduling and frame transfer.** The worker runs a synchronous step, copies positions into a transferable buffer, and schedules with `setTimeout`. The browser scheduler, 16.67 ms timer granularity, buffer copy, and message delivery can all affect observed FPS. The current code has no worker-internal step timestamp.
4. **Rendering and position upload.** The renderer has efficient reuse and texel-fetch, but every new frame still uploads positions and the positions texture; arrow geometry is CPU-built. The renderer timing is draw-call submission timing, not GPU completion. This may be a substantial fraction even if physics is fast.
5. **Interaction round trips.** GPU picking uses a full FBO pass plus `readPixels`; drag then waits for a worker frame. The documented 101 ms drag p95 makes this a user-visible path to investigate independently of simulation throughput.
6. **Cold open and graph rebuild.** The 607 ms cold-open p95 includes worker boot, snapshot decode, graph/renderer setup, first sim frame, and first paint. GPU shader compilation/device creation could make this worse unless pipelines are initialized early and cached.

## Proposed GPU pipeline (only if the experiment passes the gate)

A credible GPU experiment has two possible scopes; they are not equivalent:

### A. GPU forces with an existing WebGL2 renderer

1. Keep the Rust graph snapshot, dense indices, masses, edges, and current WebGL2 renderer.
2. Create a WebGPU device in a controlled compute context (worker or main thread), subject to browser/webview support and limits.
3. Maintain position, velocity, acceleration, edge, and spatial-index/tree storage buffers.
4. Upload initial state and a compact pin/reheat state; submit compute passes for force calculation and integration.
5. Copy positions to a mapped/staging buffer only when the renderer needs a CPU snapshot, then upload to WebGL2. This preserves the current renderer but adds readback latency and bandwidth. A mapped readback cannot be treated as a free handoff.
6. Keep a CPU/WASM fallback for initialization failure, unsupported adapter, device loss, validation errors, and a user/settings policy.

This scope tests whether parallel force work helps, but it may be dominated by CPU tree construction and GPU-to-CPU readback. It is not a complete “GPU graph” pipeline.

### B. GPU compute plus GPU rendering

1. Keep graph construction and policy in Rust/TypeScript, but use WebGPU storage buffers as the authoritative simulation state.
2. Implement a GPU spatial index (for example, a bounded grid, Morton-sorted cells, or a GPU-built tree) and a traversal strategy that is stable and bounded for the supported graph sizes.
3. Use explicit passes for clear/accumulate, edge springs, spatial repulsion, integration, and (if required) readback for picking or labels.
4. Render nodes/edges from the same GPU buffers with WebGPU render pipelines, or provide a deliberately measured readback bridge to the current WebGL2 renderer.
5. Put drag/pin/reheat updates in queue-ordered command streams; use a small pin buffer/uniform update and avoid CPU polling in the steady state. GPU picking needs either a WebGPU pick pass/readback or the existing WebGL pick path, which must not be assumed to share state for free.

Scope B is the only design that can avoid a per-frame positions readback, but it is a renderer migration in addition to compute work. It should not be bundled into an unmeasured physics cutover.

## Bottleneck matrix and confidence

| Area           | Current evidence                                                  | GPU hypothesis                                                                       | Confidence in hypothesis | Required proof                                                                                             |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Quadtree build | Rebuild + BFS reorder every CPU step; no phase timing             | GPU tree may reduce CPU work but may add sorting/atomics/irregular memory traffic    | Medium                   | Build-only and reorder-only timing, tree-node count/depth distributions across real and adversarial graphs |
| Force walk     | Barnes-Hut per node; theta 2.0; native aggregate 13.70 ms at 25k  | Parallel per-node walks can improve throughput if balanced                           | Medium                   | Same state/params, GPU kernel timing, workgroup occupancy, traversal count, CPU/GPU quality comparison     |
| Springs        | One pass per edge in Rust                                         | Edge pass parallelises, but random endpoint reads and atomics can cost               | Medium-high              | Edge count/degree distribution and separate spring timing; compare accumulator strategies                  |
| Worker/tick    | Synchronous step + setTimeout + transfer                          | Queue submission removes timer/worker handoff, but queue completion/readback remains | Medium                   | End-to-end active FPS, time-to-first-frame after pin, queue wait, readback, upload, paint                  |
| Render         | WebGL2 three draws, positions upload/texture update, dirty gating | WebGPU could avoid CPU readback; WebGL2 path cannot share WebGPU buffers             | High                     | GPU timestamps or a calibrated browser GPU trace; compare draw submission and present latency              |
| Drag           | Current 101 ms p95 interaction row; worker round trip measured    | Pin can be queue ordered, but picking/readback may dominate                          | High                     | Pick-only, pin-to-visible-frame, readback-only, and full drag distributions                                |
| Cold open      | 607 ms p95 prod interaction/cold-open row                         | Device/pipeline creation and shader compile may add latency                          | High                     | Cold/warm init, pipeline compile/cache, first dispatch, first paint, on supported and unsupported devices  |
| Quality        | Current CPU has epsilon, velocity clamp, depth cap, alpha cooling | Different tree/reduction order can change layout and settling                        | High                     | Fixed-seed visual snapshots, finite/bounds checks, average speed/alpha settling, matched-quality tolerance |
| Compatibility  | WebGL2 is shipped; WebGPU has platform gaps and no-adapter paths  | GPU path must be optional                                                            | High                     | CI/browser matrix plus runtime adapter/device/feature/limit probes and fallback drill                      |

## Comparison with `vibe-graph-layout-gpu`

### What the claim says

The crate's public README claims 185 FPS at 1,000 nodes, 110 FPS at 9,000 nodes, and 60+ FPS at 10,000+ nodes, with approximate speedups of 18x, 110x, and >60x versus “traditional CPU.” This is an external project claim. This research did not rerun the crate's benchmark, inspect its benchmark hardware, or verify the reported FPS with a reproducible harness.

Primary source: [`vibe-graph-layout-gpu` README on docs.rs](https://docs.rs/crate/vibe-graph-layout-gpu/latest/source/README.md).

### Why it is not comparable to Basalt's 13.70 ms

- **Different baseline algorithm.** vibe's table labels its CPU baseline “Traditional CPU” and describes $O(n^2)$ Fruchterman-Reingold. Basalt's benchmarked path is already Barnes-Hut $O(n\log n)$-style tree traversal. A 110x comparison against naive pairwise forces cannot be read as a 110x expected improvement over Basalt.
- **Different hardware and workload details are not published in the README.** Native adapter, CPU, graph generator, edge count, warm-up, readback policy, render work, power state, and whether the number is a simulation step or complete application frame are not established by the claim.
- **Different size and quality.** The headline is 9,000 nodes and `theta = 0.8`; Basalt's recorded number is 25,000 nodes and `theta = 2.0`. FPS is not a quality-normalized metric. A faster, less accurate tree walk is not a like-for-like layout result.
- **The source reveals a CPU tree in the native Barnes-Hut path.** The crate's architecture diagram and `layout.rs` show a CPU `QuadTree::build()` from current positions, followed by GPU buffer/tree updates. The native `step()` reads positions back, rebuilds the CPU tree, uploads it, dispatches compute, and reads positions back again. Thus the headline should not be read as proof that a fully GPU-resident tree and zero-readback renderer were measured.
- **The WASM path is weaker than the README's headline suggests.** In `layout.rs`, the WASM target explicitly uses `SIMPLE_FORCE_SHADER` and an empty tree; the Barnes-Hut path is compiled for native. Its WASM `step()` is non-blocking, periodically requests readback, and can return stale positions. Therefore the native 110 FPS claim cannot be assumed to describe WebGPU-in-a-web-worker behavior.
- **Its readback cadence is not equivalent to Basalt's current frame contract.** The crate stores an async readback interval and a pending flag; Basalt posts a fresh position buffer on every simulation tick. The two FPS definitions may count different work.

Conclusion: vibe is evidence that a Rust/wgpu Barnes-Hut-style implementation can produce impressive native results under some conditions. It is **not evidence for a 110x Basalt opportunity, not evidence of WebGPU/browser performance, and not a drop-in design reference**. A fair comparison must use the same graph, initial positions, physics parameters, quality metric, tree location, readback policy, renderer, device, and frame definition.

## Fallback policy

The fallback is a product requirement, not an error path to defer until after a GPU prototype.

| Device/context                                                                   | Default policy                                                                | Required behavior                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebGPU available, capable hardware                                               | Opt-in initially; later default only after the benchmark gate                 | Probe adapter/device, features, limits, and device loss. Use a small, cancellable initialization budget.                                                                                       |
| Integrated GPU                                                                   | Default to CPU/WASM unless the same benchmark shows a clear, energy-aware win | Avoid making a high-power GPU path the only path for ordinary laptops. A user setting may force CPU or GPU.                                                                                    |
| Software adapter / fallback adapter                                              | Do not enable by default                                                      | Detect/record the adapter where available, run a bounded smoke test, and retain CPU/WASM. A software implementation can satisfy WebGPU but can be slower than the current path.                |
| No `navigator.gpu`, no adapter, no device, or secure-context restriction         | CPU/WASM                                                                      | Preserve the current graph, including worker, WASM, WebGL2, drag, and fallback edge shader.                                                                                                    |
| WebGPU feature/limit missing, shader/pipeline validation failure, or device lost | CPU/WASM after a bounded failure                                              | Latch the failure for the session/view, report telemetry without blocking the graph, tear down GPU resources, and start/keep the CPU path from a known state. Do not silently switch mid-drag. |
| WebGL2 unavailable                                                               | Existing failure/degraded behavior                                            | This research does not change the renderer's existing no-WebGL2 policy. GPU compute cannot make a missing renderer draw.                                                                       |

The exact adapter classification is not available on every browser, so policy must be capability-first: request a device, validate required limits/features, run a smoke dispatch, and use a safe default on failure. Never use “adapter exists” as proof of acceptable performance.

## Minimum benchmark protocol before an architecture decision

Run this protocol on the **production** app/webview, with the same Rust release profile and the same initial graph/state for each path. Use both the real 25k vault and a fixed synthetic adversarial graph (clustered nodes, many degree-0 nodes, a high-degree hub, and high edge count). Report distributions, not a single FPS.

1. **Fixtures and quality:** record node count, edge count, degree distribution, initial position hash, `theta`, masses, dt/damping, fixed seed, and renderer settings. Include Basalt's current `theta = 2.0`; if testing a quality-normalized `theta = 0.8`, label it as a different quality target.
2. **Warm-up and state:** warm the device/pipelines and discard shader compilation and first-use allocations from steady-state timing, while separately reporting cold-open numbers. Reset to identical state before each sample.
3. **Sampling:** run at least 600 active simulation frames or 30 seconds, whichever is longer, at a 60 Hz target; collect p50, p95, and max frame interval, simulation step time, and time to visible frame. Repeat at least five times per machine/path and retain raw reports.
4. **Phase attribution:** measure tree build/reorder, force traversal, springs, gravity/integration, edge/position upload, worker queue/message delay, GPU dispatch, queue completion, mapping/readback, WebGL/WebGPU draw submission, GPU completion, and present/paint. For WebGPU, use `timestamp-query` only when the optional feature is present; its absence must be recorded, not treated as zero timing.
5. **Interaction traces:** separately report GPU pick-only, pin dispatch-to-queued-submit, pin-to-first-visible-frame, pan, zoom, reheat, and settle. Use the existing graph benchmark's real event path, but add the missing worker/GPU phase timestamps.
6. **Quality checks:** after fixed numbers of steps, compare CPU and GPU positions using a declared tolerance (for example, a visual/settling metric plus bounded coordinate error), finite/bounds checks, alpha/settling time, and screenshots. Do not claim parity from FPS.
7. **Resource and stability checks:** record adapter/device identity where permitted, limits, memory pressure, device-loss recovery, context loss, frame pacing, and power mode. Test a software/fallback path and an unsupported/no-WebGPU path.
8. **Decision threshold:** adopt GPU as default only if it improves sustained active interaction/frame pacing on the supported hardware matrix, preserves the selected quality contract, does not make cold-open or fallback materially worse, and has a tested failure handoff. Otherwise keep it as an optional experiment.

## Phased recommendation

### Phase 0 — establish the baseline (do this first)

Add phase timing to the existing benchmark/report path, not a new renderer. Record native Rust phase times, worker/WASM step and transfer times, renderer upload/draw/present times, and the existing interaction rows on the same 25k vault. This phase can be completed without a GPU dependency.

### Phase 1 — a disposable WebGPU compute spike

Use a minimal WGSL prototype for the force/integration kernels. Start with a CPU-built tree only to validate buffer layout, limits, queue behavior, and numerical quality. It is not the production design and must not be used to claim a full GPU-tree result. Run the minimum protocol on native `wgpu` and in the actual webview where available. Measure tree build separately from GPU force.

### Phase 2 — choose the spatial-index strategy

Only after Phase 1, compare a GPU-resident index (bounded grid/Morton sort or a GPU tree) against the CPU-tree-plus-GPU-force path. Record tree build, traversal count, load balance, memory, and quality. If the tree is still a bottleneck, optimize/measure that before porting rendering.

### Phase 3 — choose the renderer handoff

If GPU compute wins but WebGL2 readback does not, prototype WebGPU rendering from the same storage buffers. If readback is acceptable, retain WebGL2 and make the cost explicit. Do not build a WebGPU renderer merely because WebGPU compute is available.

### Phase 4 — gated rollout

Ship the CPU/WASM path first. Add an explicit experimental GPU setting, adapter telemetry, and a one-click fallback. Expand the default only after the cross-device benchmark, quality checks, and failure drills pass. Reconsider a future ADR only then.

## Risks and mitigations

| Risk                            | Why it matters                                              | Mitigation                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Tree becomes the new bottleneck | A per-step rebuild can erase force-kernel gains             | Time build/reorder separately; measure tree-node/depth distributions; consider bounded spatial indexing only after data.       |
| GPU load imbalance              | Irregular tree walks do not divide evenly by node index     | Measure traversal counts and occupancy; avoid assuming one invocation per body is optimal.                                     |
| Readback stalls                 | WebGL2 cannot consume WebGPU storage buffers directly       | Keep a measured readback prototype; evaluate WebGPU rendering before committing to a default.                                  |
| Pin races/stale frames          | Queue submission and CPU messages have different timelines  | Use queue-ordered pin commands, explicit completion/visibility state, and interaction tests that measure pin-to-visible-frame. |
| Numerical/layout drift          | CPU/GPU order and precision are not bitwise promised        | Fixed-quality tolerance tests, finite/bounds checks, and CPU fallback; do not promise exact cross-device layouts.              |
| Integrated/software regression  | A supported API can be slower or less efficient             | Capability probe, conservative default, adapter telemetry, energy-aware policy, and fallback benchmark.                        |
| Browser/webview fragmentation   | API availability and limits vary by platform/engine         | Runtime detection, no-WebGPU fallback, CI matrix, and clear “experimental GPU” status.                                         |
| Device/context loss             | GPU resources are invalid after loss                        | Bounded initialization, device-loss handler, CPU restart from known state, and no silent mid-gesture cutover.                  |
| Cold-start regression           | WebGPU device and pipeline creation add latency             | Measure cold and warm paths separately; initialize asynchronously without blocking the first useful CPU/rendered view.         |
| Overclaiming benchmark results  | FPS alone hides quality, readback, and hardware differences | Publish raw protocol and distinguish repository facts, external claims, and inference.                                         |

## Linked primary sources

### Repository evidence

- [ADR-021: Graph View Architecture](../../adr/021-graph-view-architecture.md)
- [ADR-044: Graph View Layout & WASM Simulation](../../adr/044-graph-view-layout-and-wasm-simulation.md)
- [Performance baseline](../../performance-baseline.md)
- [`ForceGraph` and `GraphParams`](../../crates/basalt-graph/src/graph_layout/force_graph.rs), [`QuadTree`](../../crates/basalt-graph/src/graph_layout/quadtree.rs)
- [`graph-wasm` bridge](../../crates/basalt-wasm/graph-wasm/src/lib.rs)
- [`graphWorker.ts`](../../apps/tauri/src/features/graph/lib/graphWorker.ts)
- [`packages/graph` renderer](../../packages/graph/README.md)
- [Obsidian most-wanted-features compilation](obsidian-most-want-features.md)

### Web platform, GPU, and profiling

- [WebGPU specification](https://gpuweb.github.io/gpuweb/)
- [WGSL specification](https://gpuweb.github.io/gpuweb/wgsl.html)
- [WebGPU correspondence reference](https://gpuweb.github.io/gpuweb/correspondence/)
- [web.dev: WebGPU is now supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
- [MDN: WebGPU API](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API)
- [MDN: GPU.requestAdapter](https://developer.mozilla.org/en-US/docs/Web/API/GPU/requestAdapter)
- [Khronos WebGL 2.0 Compute draft](https://www.khronos.org/registry/webgl/specs/latest/2.0-compute/)
- [Khronos WebGL specifications](https://registry.khronos.org/webgl/specs/latest)
- [Chrome WebGPU 120: timestamp-query quantization](https://developer.chrome.com/blog/new-in-webgpu-120)
- [Chrome WebGPU 121: timestamp queries in compute and render passes](https://developer.chrome.com/blog/new-in-webgpu-121)
- [Lukat et al., _A GPU accelerated Barnes-Hut Tree Code for FLASH4_](https://arxiv.org/html/1509.07370v2)

### Vibe comparison

- [`vibe-graph-layout-gpu` README](https://docs.rs/crate/vibe-graph-layout-gpu/latest/source/README.md)
- [`vibe-graph-layout-gpu` `layout.rs` source](https://docs.rs/crate/vibe-graph-layout-gpu/latest/source/src/layout.rs)
- [`vibe-graph-layout-gpu` `quadtree.rs` source](https://docs.rs/crate/vibe-graph-layout-gpu/latest/source/src/quadtree.rs)
- [`vibe-graph-layout-gpu` `gpu.rs` source](https://docs.rs/crate/vibe-graph-layout-gpu/latest/source/src/gpu.rs)

## Bottom line

GPU compute is a credible **experiment** and may become a Basalt accelerator, especially if the spatial tree and per-frame renderer handoff are solved. It is not justified as a default replacement today: WebGL2 is not a portable compute API, the spatial tree remains an unmeasured likely cost, WebGPU requires explicit synchronization and a renderer/readback choice, numerical parity is not guaranteed, and the vibe 110 FPS/110x claim is not comparable to Basalt's Barnes-Hut CPU result. Measure Basalt's phases first, then let a same-state, same-quality, same-device benchmark decide.
