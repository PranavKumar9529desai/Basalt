# basalt-wasm — WebAssembly C-ABI Bridges

Container crate for the two **wasm32-unknown-unknown C-ABI bridge crates**:
parts of Basalt's Rust compute compile to WASM and run inside the webview /
Web Worker, so interactive paths (per-keystroke frontmatter parsing, force
layout) never round-trip through host IPC. Each member is a raw
`#[no_mangle] extern "C"` surface loaded via `vite-plugin-wasm` `?init`; each is
its own **standalone workspace** so `cargo build --target wasm32-unknown-unknown`
does not pull the host workspace (which cannot build for wasm) — see
[ADR-007](../../docs/adr/boot-vault/007-rust-crate-restructure.md) footnote.

## Members

| Bridge | Wraps | Exported C-ABI | Deps |
| --- | --- | --- | --- |
| `frontmatter-wasm/` | synchronous frontmatter parser (`basalt_parser::frontmatter::parse_frontmatter`) | `fm_alloc`, `fm_parse`, `fm_ptr`, `fm_len` | `basalt-parser`, `basalt-types`, `serde_json` |
| `graph-wasm/` | graph force layout (`basalt_graph` `ForceGraph`, Barnes-Hut) | `graph_alloc_edges`, `graph_seed`, `graph_build`, `graph_step`, `graph_node_count`, `graph_edge_count`, `graph_positions_ptr`, `graph_edges_ptr`, `graph_alpha`, `graph_reheat`, `graph_set_position` | `basalt-graph` |

Both are `cdylib` + `rlib`. `frontmatter-wasm` uses a size-optimized
release profile (`opt-level = "z"`, `lto`); `graph-wasm` optimizes for
throughput instead (`opt-level = 3`, `codegen-units = 1`) — it is a hot loop
whose cost lands on the UI thread every frame.

## C-ABI memory contracts

Both bridges share one pattern — **alloc → write → operate → read** over wasm
linear memory — backed by `thread_local!` `RefCell` singletons (never
`static mut`), so pointers returned to JS stay valid for the sequence. There is
exactly **one buffer/state at a time**: re-allocating or rebuilding invalidates
the previous pointer, and reads happen on the same synchronous call stack.

**`frontmatter-wasm`** (`fm_alloc`/`fm_parse`/`fm_ptr`/`fm_len`):
`fm_alloc(capacity)` returns a linear-memory offset; JS writes the document
text (UTF-8) through it. `fm_parse(input_offset, input_len)` returns the byte
length of the serialized JSON model (0 = no model / serialization failure); the
JSON is read back via `fm_ptr()` + `fm_len()`. `fm_parse` asserts
`input_offset` matches the base of the owned input buffer — no caller-supplied
raw pointer is ever dereferenced. The JSON is a serialized
`FrontmatterModel` (from `basalt-types`).

**`graph-wasm`**: `graph_alloc_edges(capacity)` returns the offset of a
`2 * capacity`-slot `u32` buffer; the worker copies the flat edge pairs there,
then `graph_build(node_count, edges_offset, edge_count)` reads them — deriving
its slice from the owned `EDGE_BUF` with an `assert_eq!` on the offset
(UB-class removed,
[ADR-023](../../docs/adr/performance/023-rust-crates-quality-refactor.md) footnote). `graph_seed(n, degree, seed)`
is the alternative *synthetic* path (proof fallback). After building, output is
zero-copy: `graph_positions_ptr()` → flat `f32` `[x0, y0, x1, y1, …]`
(length `graph_node_count() * 2`), `graph_edges_ptr()` → flat `u32`
`[u0, v0, u1, v1, …]` (length `graph_edge_count() * 2`), both `null` until a
graph exists. `graph_alpha()` reports cooling (1.0 full force, decaying; the
worker stops ticking below ~0.03), `graph_reheat()` restarts the layout, and
`graph_set_position(index, x, y)` pins a node (node drag).

## Build

```sh
cargo build --target wasm32-unknown-unknown --release   # from inside a member crate
```

`scripts/build/build-frontmatter-wasm.sh` and `scripts/build/build-graph-wasm.sh` drive the
two builds; the graph artifact is copied to
`apps/desktop/src/renderer/features/graph/components/graph_sim.wasm` to match the
`?init` import in `graph/lib/graphWorker.ts`. No benches live here — these are thin shims
([crates/README.md](../README.md)).

## Member READMEs

- [`frontmatter-wasm/README.md`](frontmatter-wasm/README.md) — API table, frontend usage (`frontmatter-wasm.ts`), ADR-015/019
- [`graph-wasm/README.md`](graph-wasm/README.md) — API table, build & verify (`bun run build:wasm` / `verify:wasm`, `verify.mjs`), ADR-014

## Documentation

- [ADR-007 — Rust crate restructure](../../docs/adr/boot-vault/007-rust-crate-restructure.md): the container + standalone-workspace rationale
- [ADR-013 — Desktop-tier performance](../../docs/adr/ui-layout/013-desktop-tier-performance.md): WASM compute + worker rendering
- [ADR-014 — Graph view architecture](../../docs/adr/spatial-views/014-graph-view-architecture.md): the graph bridge tier
- [ADR-015 — Frontmatter engine](../../docs/adr/editor/015-frontmatter-engine.md): synchronous WASM keystroke parse
- [ADR-023 — Rust crates quality refactor](../../docs/adr/performance/023-rust-crates-quality-refactor.md): C-ABI pointer-safety fixes
- [ADR-036 — Graph view layout & WASM simulation](../../docs/adr/spatial-views/036-graph-view-layout-and-wasm-simulation.md): Barnes-Hut, C-ABI, double-buffering