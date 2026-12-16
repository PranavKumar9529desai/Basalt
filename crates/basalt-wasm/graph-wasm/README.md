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
size pass. Opt-level was chosen by A/B measurement at 25k nodes (ADR-0140
decision 34): cargo O3 + Binaryen `-Oz` beat cargo `-z` + `-Oz` on step time
in interleaved rounds (see the comment in `Cargo.toml`); the `-z` profile
survives only as the losing arm of that measurement.

## Public API (C-ABI)

All `#[no_mangle]` `extern "C"`:

| Function                | Purpose                                            |
| ----------------------- | -------------------------------------------------- |
| `graph_alloc_edges(count)` | Allocate the edge buffer in wasm linear memory   |
| `graph_seed(...)`       | Seed positions (synthetic layout path)             |
| `graph_build(nodes, edges_ptr, ...)` | Build a `ForceGraph` from flat edge arrays |
| `graph_step()`          | Advance the simulation one fixed timestep          |
| `graph_step_budgeted(budget)` | Advance by at most `budget` work items (insertions + repulsion bodies + link edges); `1` = step complete, `0` = more ticks (ADR-0140 §30) |
| `graph_bh_drops()` / `graph_reset_drops()` | Barnes-Hut subtrees dropped at the 256-entry stack bound, cumulative |
| `graph_node_count()` / `graph_edge_count()` | Sizes                     |
| `graph_positions_ptr()` | Flat `f32` `[x0,y0,...]` positions buffer (zero-copy) |
| `graph_edges_ptr()`     | The edge index buffer                              |
| `graph_alpha()` / `graph_reheat()` | Simulation cooling control        |
| `graph_set_position(i, x, y)` | Pin a node; returns an error code (below) |
| `graph_set_params(...)` | Update physics params; returns an error code |
| `graph_wasm_simd()`     | `1` when built with wasm SIMD128 (artifact guard)  |

Error codes (ADR-0140 decision 33) — entry points never trap on caller
error, and a rejected call never mutates the sim, so the worker recovers by
continuing to tick: `0` ok, `1` no graph built, `2` non-finite input
rejected, `3` node index out of range, `4` edge-buffer problem
(`graph_build`/`graph_alloc_edges` returning `0`). Tick-splitting preserves
physics exactly: alpha decays once per completed step, and the verify
harness asserts ticked positions are bit-identical to a whole `graph_step`
at 25k nodes.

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

Beyond the fixtures it asserts, at 25,000 nodes: a budgeted step actually
splits across ticks, median tick time stays within the frame-budget
allowance, ticked positions are bit-identical to a whole step, alpha decays
exactly once, and the Barnes-Hut drop counter stays at zero. A final mode
checks the ABI hardening codes (non-finite/index/build rejections) and that
the sim recovers without rebuild. The full-step cost at 25k was ~47ms idle
when measured for this work — far over a 16ms frame — which is why the
budgeted protocol exists.

## Documentation

- ADR-014: [Graph View Architecture](../../../docs/adr/spatial-views/0014-graph-view.md)
