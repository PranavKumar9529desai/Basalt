# Basalt Crates

Domain libraries for the Basalt backend. Pure Rust compute — no host runtime, no IPC, no
business state. Each crate owns one concern; dependencies flow downward only.

## Crate Map

```
basalt-types ─────────────────── leaf: shared domain types, no basalt deps
  ▲         ▲          ▲
  │         │          └─────────────────── basalt-task      (grammar only, pure compute)
  │         └────────────────────────────── basalt-parser
  └─────────────────────────────────────── basalt-graph
                     basalt-canvas          (standalone — no basalt deps)
                     basalt-kanban          (standalone — no basalt deps)

  basalt-drawing ◀── basalt-types
  basalt-calendar       (standalone — no basalt deps)

  basalt-vault ◀── basalt-parser · basalt-graph · basalt-drawing · basalt-canvas ·
                   basalt-kanban · basalt-calendar · basalt-types
  basalt-tables ◀── basalt-task · basalt-parser · basalt-graph · basalt-vault · basalt-types
  basalt-bases ◀── basalt-tables · basalt-parser · basalt-vault · basalt-types
  basalt-mutate ◀── basalt-task · basalt-parser · basalt-types
  basalt-search ◀── basalt-vault · basalt-types

  wasm bridges (standalone workspaces — not workspace members):
    frontmatter-wasm ──▶ basalt-parser · basalt-types
    graph-wasm ──▶ basalt-graph
```

### Workspace membership

`crates/` holds the 12 domain crates, all members of the root `[workspace]`
(which also includes `apps/plugins/host`, `apps/plugins/sdk`, and `crates/basalt-napi`).
`crates/basalt-wasm/` is a **standalone directory** containing two bridge
crates, each with its own `[workspace]` — `cargo build
--target wasm32-unknown-unknown` inside a bridge does not pull the host
workspace (ADR-007).

The **WASM plugin ecosystem does not live here** — it moved to `apps/plugins/`
(sdk, host, template, examples, harness) and is documented in the
[`apps/plugins/README.md`](../apps/plugins/README.md).

| Crate | Purpose |
|---|---|
| `basalt-types` | Shared domain types: `FileMetadata` + `Span`, `FrontmatterModel`, `TypedValue`, `DocumentKind` / `EntryFacts`, `TaskData`/`TaskStatus`/`TaskPriority`, search result shapes, path/wikilink utils. Data-model only — no parsing, no AST (ADR-015, 030, 041, 048, 052) |
| `basalt-parser` | Zero-AST metadata scanning (frontmatter, links, embeds, tags, headings, block IDs, tasks) straight from bytes, typed YAML frontmatter with UTF-16 spans, surgical wikilink/path rewriting, and DQL query grammar (nom → `QueryPlan` + AST). No CommonMark renderer (ADR-012, 022, 023, 027, 028) |
| `basalt-graph` | Wiki-link/tag `NoteGraph`, string interning (`StringArena`), Barnes-Hut force-directed layout (`ForceGraph`) remapping to flat `f32` positions (ADR-014) |
| `basalt-task` | Task line grammar only: checkbox-char ↔ status, priority emoji ↔ level, status cycle, signifier parsing, lossless serialization, urgency scoring. Pure compute, no vault (ADR-040 Phase 1) |
| `basalt-canvas` | JSON Canvas 1.0 parse/serialize/validate (`.canvas` files). Standalone — no basalt deps (ADR-028) |
| `basalt-drawing` | `.excalidraw.md` shell + raw `.excalidraw` JSON parse/serialize, LZString `compressed-json` read-only support, text-element extraction for search. `basalt-types` only (ADR-028) |
| `basalt-calendar` | Marker-note calendar: `calendar-plugin: calendar` frontmatter + one fenced ```ics block, parse/serialize to `CalendarModel`, untitled-note creation, `.ics` import wrapper (ADR-051) |
| `basalt-kanban` | Obsidian kanban-plugin board format, byte-identical round-trip parse/serialize. Standalone — `serde` only (ADR-042) |
| `basalt-vault` | In-memory `Vault`, fused parallel disk indexing (`prepare_note_batch`), incremental reindex, persistent ACID `VaultDb` cache (`redb` — per-note rows, not a whole-vault dump; ADR-052), debounced file watcher, flat tree, graph snapshot, leaf-kind classification, wikilink backlink contexts (ADR-052, 044, 052, 060) |
| `basalt-tables` | DQL query execution (FROM / WHERE / SORT / GROUP BY / FLATTEN / aggregates) + task query execution (collect, filter, sort, panel). `QueryResult` wire types for the frontend (ADR-020, 028, 045, 048) |
| `basalt-bases` | Obsidian Bases (`.base`) engine: order/unknown-key-preserving YAML config, Bases filters lowered into the shared DQL `Expr`, and full-vault row building + filter/sort/page returning one page with honest totals. A `.base` is a vault asset, never a note |
| `basalt-mutate` | Pure-Rust structured note mutator: single-scan `NoteMutationBatch` logical overlay for frontmatter properties, inline fields, and task lines with cumulative ordered edits, per-mutation undo payloads, and single-pass byte-patch emission. No filesystem I/O, no database, no search |
| `basalt-search` | Tantivy BM25 full-text + Nucleo fuzzy filename search, lazy/batched commit policy (ADR-006) |
| `basalt-wasm/` | Standalone directory: `frontmatter-wasm` (sync frontmatter parse C-ABI bridge) and `graph-wasm` (Barnes-Hut force layout C-ABI bridge). Each is its own workspace (ADR-007, 020, 021, 022, 044) |

## File Structure

Most workspace crates follow this layout:

```
crates/basalt-<name>/
├── Cargo.toml          ← crate metadata, dependencies, [dev-dependencies]
├── README.md           ← crate-specific API docs (points back here for rules)
├── benches/            ← Criterion benchmarks (optional — not all crates have hot paths)
│   └── <name>.rs
├── src/
│   ├── lib.rs          ← small: pub mod + pub use re-exports only
│   ├── <module>.rs     ← flat files for simple modules
│   └── <module>/       ← subdirectory for god-module splits
│       ├── mod.rs      ← entry point + re-exports
│       ├── <piece>.rs  ← decomposed responsibilities
│       └── tests.rs    ← dedicated test file (loaded via #[cfg(test)] mod tests;)
└── tests/              ← integration tests (basalt-tables, basalt-kanban)
    └── <name>.rs
```

**Variances by crate:**
- No `benches/`: `basalt-calendar`, `basalt-canvas`, `basalt-drawing`, `basalt-kanban`, `basalt-task`, `basalt-wasm/*`
- Has `tests/`: `basalt-tables` (full integration suite), `basalt-kanban` (fixture round-trip)
- `basalt-drawing` has neither — its Excalidraw round-trip fixture harness was removed 2026-09-25; unit tests are inline in `src/obsidian/`

### Module patterns

| Pattern | When to use | Examples |
|---|---|---|
| Flat `foo.rs` | Single concern, ≤ 450 loc | `arena.rs`, `page_row.rs`, `line.rs` |
| `foo.rs` + `foo/` | God-module split (was ≥ 500 loc) | `query/`, `graph_layout/`, `asset_index/`, `tantivy/`, `value/`, `tree/`, `obsidian/`, `parse/` |
| `tests/` dir | Integration tests that exercise the public API surface | `basalt-tables/tests/`, `basalt-kanban/tests/` |

Subdirectories always use `mod.rs` as the entry point. `mod.rs` owns
`pub use` re-exports so `lib.rs`'s `pub mod` stays unchanged.

### Test locations

| Strategy | Where | Used by |
|---|---|---|
| Inline `#[cfg(test)] mod tests` | Same file, bottom | Most crates (quick unit tests) |
| Dedicated `tests.rs` in submodule | `module/tests.rs`, loaded via `mod tests;` under `#[cfg(test)]` | `basalt-parser` (metadata/, task_scan/, link_rewrite/), `basalt-graph/graph_layout/`, `basalt-vault/asset_index/`, `basalt-tables/task_query/`, `basalt-kanban/parse/`, `basalt-drawing/obsidian/` |
| Dedicated `tests/` dir in submodule | `module/tests/` with multiple files | `basalt-parser/query/tests/` |
| Integration `tests/` dir | `crates/<name>/tests/` | `basalt-tables`, `basalt-kanban` |

New code should prefer **inline `#[cfg(test)]`** for unit tests (colocated
with the code they test). Use a dedicated `tests.rs` when the test block
exceeds ~100 lines. Use the `tests/` directory only for integration tests
that exercise the public API surface.

### Benchmarks

Live in `benches/` at the crate root. Named after what they measure
(`query_execution.rs`, `search_query.rs`), not generic `bench1.rs`.

| Crate | Benchmarks |
|---|---|
| `basalt-graph` | `graph_step`, `arena_growth`, `graph_query`, `graph_insert` (4) |
| `basalt-search` | `search_query`, `search_reindex`, `index_docs` (3) |
| `basalt-vault` | `index_walk` (1) |
| `basalt-tables` | `query_execution`, `task_query` (2) |
| `basalt-parser` | `parse_metadata` (1) |
| `basalt-task` | — (grammar only; no hot paths, no `[[bench]]`) |
| `basalt-types` | — (shared types, no hot paths) |
| `basalt-canvas` | — |
| `basalt-drawing` | — |
| `basalt-kanban` | — |
| `basalt-wasm/*` | — (thin shims) |

Run with: `cargo bench --bench <name> -p basalt-<crate>`

## Coding Rules

Mandatory conventions for all `crates/` code live in
[`docs/conventions/rust.md`](../docs/conventions/rust.md) · full rationale:
[ADR-023](../docs/adr/performance/0023-rust-quality.md).

## Verification (every change)

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

For performance-claiming changes, also run Criterion benches at 5k and 25k
fixtures and verify no regression.
