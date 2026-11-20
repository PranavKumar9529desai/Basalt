# Rust quality

- Status: accepted

Rust quality-hardening: typed errors, module splits, value-type unification and allocation discipline. Module first, crate last — split a file by responsibility and let the compiler enforce the boundary. Every perf-claiming change is gated on Criterion benches at 5k and 25k; verification is `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo fmt --check`, plus `bunx tsc --noEmit` / `bun run lint` when TS mirrors change.

## 2. Practices adopted

### 2.1 File/module structure
Split `foo.rs` into `foo/{mod,pieces}.rs`: file ≤ ~450 loc soft / 500+ smell, function ≤ ~40 loc, one `impl` block per concern. `lib.rs` is small and intentional — `pub mod` + `pub use` only. Prefer `pub(crate)` over bare `pub` for internal helpers.

### 2.2 Error handling
Every library crate exposes a `#[derive(thiserror::Error)]` enum with `#[error("...")]` and `#[from]`/`#[source]`, variants per caller-branch; callers match variants. `anyhow` only at the app boundary — never in a library public API, never `Result<_, String>`. No silent degradation in library code: indexer read errors and flush failures log. Panics are a bug or a provable invariant: `expect("...")` with the reason, never bare `unwrap()`, never on user-controllable state. `#[must_use]` on public fallible/`Result`/`Option` returns and key value types (§2.2).

### 2.3 Newtypes and the type system
`type NodeId = u32` becomes a real newtype with derived `Copy`, `Eq`, `Hash`, `Ord` and `#[serde(transparent)]` (wire-compatible). `QueryColumn.type_: String` becomes a closed `QueryColumnType` enum (`text|number|date|checkbox|link|list`) serializing to lowercase snake_case (§2.3). Field accessors aim for a named `FieldPath` (not shipped). Growing enums are `#[non_exhaustive]` so downstream matches need a `_` arm. Borrow-by-default: take `&str`/`&[T]`, return `&str`/`Cow<'_, str>` where ownership is unnecessary.

### 2.4 Macros
Last resort, for syntax a function cannot produce. Prefer function/generic, then `macro_rules!`, then rarely proc; keep expansions small and Rust-shaped.

### 2.5 Performance
Reuse and pre-size collections (`with_capacity`, `.clear()` reuse, scratch buffers instead of per-frame `Vec` rebuilds). Zero-copy/borrow in hot paths: `&str` returns, `Cow`, `eq_ignore_ascii_case` over `to_lowercase()`. Algorithmic fixes before micro-optimizations: HashMap-indexed O(N) `group_rows`, `partition_point` for the snippets byte→char map. Measure, don't guess — Criterion benches at 5k and 25k gate perf claims (§2.5).

### 2.6 Lint / tooling
`clippy.toml` at the workspace root sets cognitive-complexity, too-many-arguments and type-complexity thresholds. `cargo clippy --workspace --all-targets -- -D warnings` is clean and wired into CI alongside `cargo test --workspace`; `bun run lint:rust` runs both locally. `cargo fmt --all --check` is clean in dev (no CI fmt gate yet).

## 3. By-crate disposition

- `basalt-parser`: `query.rs` god module → `query/{mod,ast,parse,tests}.rs`; `metadata.rs` decomposed via `parse_frontmatter` + `scan_body_tokens`. Open: `source_not/and/or` simplification, bad-LIMIT handling, `PartialEq` on `f64`.
- `basalt-vault`: `asset_index.rs` → `asset_index/{mod,file_type,info,hash,tests}.rs`; `resolve_asset` uses `eq_ignore_ascii_case`, dead always-zero `broken_embed_count` removed, `infer_mime_type` → `&'static str`. Open: `register_embeds`/`register_links` dedup, `VaultCache::load` error channel, `md5` upgrade.
- `basalt-graph`: `graph_layout.rs` → `graph_layout/{mod,params,layout_graph,force_graph,tests}.rs`; `reorder_tree` scratch buffers, `NodeId` newtype, dead `let _` removed. Open: single allocation in `arena::get_or_insert`.
- `basalt-search`: `anyhow` → typed `SearchError` (Io/Tantivy `#[from]`); `AhoCorasick` hoisted to one per-query `TermMatcher`; O(n²) snippets → `partition_point`; `let _ = flush_pending()` → `flush_best_effort` logs. Open: `SchemaFields` for `build_schema`, slimmer `TantivyIndex::new`.
- `basalt-tables`: `ParseError` → `DqlError` (`thiserror`, `#[from] ParseError`), `execute_query -> Result<QueryResult, DqlError>`; `expect` panic → `Option`-returning `first_page`; O(N·G) `group_rows` → O(N); `type_` → `QueryColumnType`; cross-type `Equal` conflation fixed by the grouper keying. Open: deterministic default sort for un-SORTed DQL (§3).
- `basalt-wasm`: `graph_build` derives its slice from the owned `EDGE_BUF` via an offset param with `assert_eq!` + SAFETY doc, removing a UB class; duplicated `[profile.release]` consolidated at the workspace root. Open: unify the two alloc/parse patterns.
- `basalt-types`: two parallel typed-value systems collapsed into one internally-tagged `TypedValue`; `FrontmatterValue::None => PropertyType::Text` lie fixed to `property_type() -> Option<PropertyType>`; `Document`/`FileMetadata` Default/`new()` duplication removed.

**Value-type unification (Phase 2):** one internally-tagged `TypedValue` (`{"type":"text","value":...}`) in `basalt-types`, with `FrontmatterValue` as a type alias and one shared `yaml_to_typed` converter (date + datetime + wikilink classification). The parser's `yaml_to_value`/`infer_string`/`is_iso_*`/`first_wikilink_target` are deleted in its favor. A `DateTime` variant is added for frontmatter date-times, `GroupKey::from_typed` folds it onto `Date`, `None → Null`, and frontend mirrors are updated to the internally-tagged shape. The wire contract is verified by a serde round-trip test.

**Open debt:** the items marked "Open" above plus a Phase-3 type-safety pass (`FieldPath`, `Display`/`FromStr`, `#[must_use]`, `Expr` Display, moving `compare_typed`/`is_truthy`), unified benchmark fixtures (`benches/common.rs`) and a CI fmt gate.
