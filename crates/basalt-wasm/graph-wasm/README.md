# graph-wasm — Graph Force-Layout WASM Bridge

A minimal **standalone** WASM bridge for the graph force-layout simulation
(ADR-014 Phase 2). Roots a `ForceGraph` (from `basalt-graph`), feeds it flat
edge arrays written into wasm linear memory, and steps the Barnes-Hut layout
one fixed timestep at a time. Exposes a C-ABI surface consumed by
`graph/lib/graphWorker.ts` on the frontend.

Standalone `<workspace>` (like `frontmatter-wasm`) so
`cargo build --target wasm32-unknown-unknown` does not pull the whole repo
workspace. `cdylib` + `rlib`; the release profile stays tuned for throughput
(`opt-level = 3`, `codegen-units = 1`) because `step()` is a per-frame hot loop,
while the committed artifact is built with `[profile.wasm]` and a Binaryen
size pass.

## Public API (C-ABI)

All `#[no_mangle]` `extern "C"`:

| Function                | Purpose                                            |
| ----------------------- | -------------------------------------------------- |
| `graph_alloc_edges(count)` | Allocate the edge buffer in wasm linear memory   |
| `graph_seed(...)`       | Seed positions (synthetic layout path)             |
| `graph_build(nodes, edges_ptr, ...)` | Build a `ForceGraph` from flat edge arrays |
| `graph_step()`          | Advance the simulation one fixed timestep          |
| `graph_node_count()` / `graph_edge_count()` | Sizes                     |
| `graph_positions_ptr()` | Flat `f32` `[x0,y0,...]` positions buffer (zero-copy) |
| `graph_edges_ptr()`     | The edge index buffer                              |
| `graph_alpha()` / `graph_reheat()` | Simulation cooling control        |
| `graph_set_position(i, x, y)` | Pin a single node position               |
| `graph_wasm_simd()`     | `1` when built with wasm SIMD128 (artifact guard)  |

Positions are exposed as a flat `f32` `[x0,y0,...]` buffer for **zero-copy**
rendering — no per-frame serialization.

## Build & verify

The built artifact becomes `apps/desktop/src/renderer/features/graph/components/graph_sim.wasm`.
The crate's real output name is `graph_wasm.wasm`; `scripts/build/build-graph-wasm.sh`
copies it to `graph_sim.wasm` to match the `?init` import in `graph/lib/graphWorker.ts`.

```bash
bun run build:wasm    # regenerate graph_sim.wasm (runs verify.mjs on the copy)
bun run verify:wasm   # drive the C-ABI surface via crates/basalt-wasm/graph-wasm/verify.mjs
```

`verify.mjs` exercises both the `graph_seed` and `graph_build` paths, and loads
the committed `graph_sim.wasm` by default (pass a path as `argv[2]` for another
artifact). It asserts `graph_wasm_simd() === 1`, so a scalar rebuild fails the
build instead of silently shipping: the SIMD flag lives in this crate's
`.cargo/config.toml`, scoped to the `wasm32-unknown-unknown` target.

## Documentation

- ADR-014: [Graph View Architecture](../../../docs/adr/spatial-views/0014-graph-view.md)
