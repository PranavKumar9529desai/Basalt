# Basalt Crates

Domain libraries for the Basalt backend. Pure Rust compute — no Tauri, no IPC, no
business state. Each crate owns one concern; dependencies flow downward only.

## Crate Map

```
basalt-types        (leaf — shared domain types, no basalt deps)
  ^
  |--- basalt-parser     (markdown parsing, frontmatter, link rewriting)
  |--- basalt-graph      (note-link graph, arena, force layout)
  |--- basalt-task       (task grammar — pure compute, no vault)
  |--- basalt-canvas     (JSON Canvas 1.0 format; standalone)
  |--- basalt-drawing    (Excalidraw format; standalone)
  |--- basalt-kanban     (Kanban board format; standalone)
         ^         ^
         |         |
    basalt-vault   |
      ^    ^       |
      |    |       |
  basalt-search  basalt-tables (DQL + task queries)
                   ^
                   |
               basalt-task (grammar only)

frontmatter-wasm ──> basalt-parser, basalt-types    (wasm bridge)
graph-wasm ──> basalt-graph                          (wasm bridge)
```

| Crate | Purpose |
|---|---|
| `basalt-types` | Foundational data model: `MarkdownNode` AST, `Document`, `FileMetadata`, `TypedValue`, search result types |
| `basalt-parser` | Markdown → AST, metadata extraction, typed YAML frontmatter, wikilink rewriting |
| `basalt-graph` | Wiki-link/tag `NoteGraph`, string interning (`StringArena`), Barnes-Hut force layout |
| `basalt-task` | Task grammar: checkbox status, signifier parsing/serialization, urgency scoring (pure compute) |
| `basalt-canvas` | JSON Canvas 1.0 parse/serialize/validate (`.canvas` files) |
| `basalt-drawing` | Excalidraw format: Obsidian shell + raw JSON parse/serialize |
| `basalt-kanban` | Obsidian Kanban plugin board format — round-trip parse/serialize |
| `basalt-vault` | In-memory vault, disk indexing, persistent cache, file watcher, tree flattening |
| `basalt-tables` | DQL query execution: FROM / WHERE / SORT / GROUP BY / FLATTEN / aggregates |
| `basalt-search` | Full-text (Tantivy) + fuzzy (Nucleo) search with lazy-commit indexing |
| `basalt-wasm/` | Wasm bridges: `frontmatter-wasm` and `graph-wasm` |

## File Structure

Every crate follows this layout:

```
crates/basalt-<name>/
├── Cargo.toml          ← crate metadata, dependencies, [dev-dependencies]
├── README.md           ← crate-specific API docs (points back here for rules)
├── benches/            ← Criterion benchmarks (named after what they measure)
│   └── <name>.rs
├── src/
│   ├── lib.rs          ← small: pub mod + pub use re-exports only
│   ├── <module>.rs     ← flat files for simple modules
│   └── <module>/       ← subdirectory for god-module splits
│       ├── mod.rs      ← entry point + re-exports
│       ├── <piece>.rs  ← decomposed responsibilities
│       └── tests.rs    ← dedicated test file (loaded via #[cfg(test)] mod tests;)
└── tests/              ← integration tests (optional, only basalt-tables uses this)
    └── <name>.rs
```

### Module patterns

| Pattern | When to use | Examples |
|---|---|---|
| Flat `foo.rs` | Single concern, ≤ 450 loc | `arena.rs`, `page_row.rs`, `line.rs` |
| `foo.rs` + `foo/` | God-module split (was ≥ 500 loc) | `query/`, `graph_layout/`, `asset_index/`, `tantivy/` |
| `tests/` dir | Integration tests that import the public API | `basalt-tables/tests/` |

Subdirectories always use `mod.rs` as the entry point. `mod.rs` owns
`pub use` re-exports so `lib.rs`'s `pub mod` stays unchanged.

### Test locations

| Strategy | Where | Used by |
|---|---|---|
| Inline `#[cfg(test)] mod tests` | Same file, bottom | Most crates (quick unit tests) |
| Dedicated `tests.rs` in submodule | `module/tests.rs`, loaded via `mod tests;` under `#[cfg(test)]` | `basalt-parser/query/`, `basalt-graph/graph_layout/`, `basalt-vault/asset_index/` |
| Integration `tests/` dir | `crates/<name>/tests/` | `basalt-tables` (all 81 tests here, zero inline) |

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
| `basalt-vault` | `index_walk`, `cache_roundtrip` (2) |
| `basalt-parser` | `parse_metadata` (1) |
| `basalt-tables` | `query_execution`, `task_query` (2) |
| `basalt-types` | — (shared types, no hot paths) |
| `basalt-wasm/*` | — (thin shims) |

Run with: `cargo bench --bench <name> -p basalt-<crate>`

## Coding Rules

Mandatory conventions for all `crates/` code live in
[`docs/conventions/rust.md`](../docs/conventions/rust.md) (extracted from
CONVENTIONS §11–§12) · full rationale:
[ADR-030](../docs/adr/030-rust-crates-quality-refactor.md).

## Verification (every change)

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

For performance-claiming changes, also run Criterion benches at 5k and 25k
fixtures and verify no regression.
