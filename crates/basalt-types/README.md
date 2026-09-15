# basalt-types — Shared Domain Types

The foundational data model for Basalt's Rust crates. Defines the
derivable/serializable types for the markdown AST, file metadata, typed
frontmatter, and search results. Everything else in `crates/` depends on this
crate; it depends only on `serde` and `serde_yaml_ng`.

Native Rust library (no wasm).

## Modules

| Module          | Provides                                                                 |
| --------------- | ------------------------------------------------------------------------ |
| `metadata`      | `FileMetadata` — tags/links/aliases + UTF-16 `Span`s (headings, tags, links, block IDs) |
| `frontmatter`   | `PropertyType`, `FrontmatterEntry`, `FrontmatterDiagnostic`, `FrontmatterDiagnosticKind`, `FrontmatterModel`; `FrontmatterValue` is a type alias for `TypedValue` (ADR-030) |
| `value`        | `TypedValue`, `compare_typed`, `parse_date_ts`, `yaml_to_typed` (ADR-030) |
| `search`        | `Highlight`, `ContextLine`, `LineMatch`, `FileMatch`, `SearchContentResult`, `FileResult` |
| `path_utils`    | `stem_of`, `stem_lower`, `is_md_path`, `is_canvas_path`, `is_note_path`, `mtime_secs` |
| `wikilink`      | `wikilink_target`, `wikilink_target_owned` |

- **`TypedValue`** — the single internally-tagged value type (ADR-030 Phase 2); `FrontmatterValue` is a type alias for it
- **`Search result types`** — snippets/highlights; see `basalt-tables` for `QueryResult`

## Documentation

- ADR-022: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../docs/adr/022-frontmatter-engine.md)
- ADR-030: [Rust Crates Quality Refactor](../../docs/adr/030-rust-crates-quality-refactor.md) — TypedValue collapse, QueryColumnType enum, thiserror errors
- ADR-008: [Native Search Architecture — Tantivy + Nucleo](../../docs/adr/008-native-search-architecture.md)

