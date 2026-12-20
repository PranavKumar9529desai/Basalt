# basalt-types — Shared Domain Types

The foundational typed data model for Basalt's Rust crates: note metadata,
typed frontmatter, the unified `TypedValue`, task data, leaf-kind
classification, the asset model, search result shapes, and shared
path/wikilink utilities.

This is a **data-model crate only** — no scanning, no parsing, no AST. The
DQL query AST (`FieldRef`, `QueryField`, `Expr`, `QueryPlan`) lives in
`basalt-parser` (`src/query/ast.rs`); scanning and parsing are its job
(ADR-012). Markdown is scanned zero-AST into the metadata types below — there
is no markdown AST type in the codebase.
`basalt-types` defines only the serializable types those crates produce and
consume across the host ↔ frontend wire.

Dependencies: `serde` (derive), `thiserror`, `serde_yaml_ng`, `serde_json`,
`chrono` (serde/std only). Pure native Rust (no wasm). This is the leaf
crate — it depends on no other `crates/` crate, and is consumed by
`basalt-parser`, `basalt-vault`, `basalt-search`, `basalt-tables`,
`basalt-task`, `basalt-graph`, `basalt-paste`, and `basalt-drawing`.

## Modules

| Module       | Provides                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `asset`      | `AssetInfo` + `FileType` — the non-document asset model (path, name, type, mime, size, hash, dimensions, `embeds_by`/`linked_by`) and its serialized classification |
| `metadata`   | `FileMetadata` + `Span` — tags/links/embeds/aliases, UTF-16 `Span`s (headings, tags, links, block IDs), extracted `tasks`, and the `leaf_kind` wire field |
| `frontmatter`| `PropertyType`, `FrontmatterEntry`, `FrontmatterDiagnostic`, `FrontmatterDiagnosticKind`, `FrontmatterModel`; `FrontmatterValue` is a type alias for `TypedValue` (ADR-023) |
| `leaf_kind`  | `DocumentKind` — closed document-surface set: `Markdown` / `Drawing` / `Canvas` / `Kanban` / `Calendar` (ADR-044, extended by ADR-051). `ContentKind`, `EntryFacts`, `sniff_content` answer the content-level facts for one path |
| `line_ending`| `split_line_ending` — one line-ending splitter for byte-surgical editors (`basalt-bases`, `basalt-paste`) |
| `task`       | `TaskData`, `TaskStatus`, `TaskPriority` — checkbox task lines with signifiers (ADR-040 Phase 1)          |
| `value`      | `TypedValue`, `compare_typed`, `type_tier`, `parse_date_ts`, `parse_datetime_ts`, `yaml_to_typed`, `yaml_to_typed_pairs` (ADR-023) |
| `search`     | `Highlight`, `ContextLine`, `LineMatch`, `FileMatch`, `SearchContentResult`, `FileResult`                 |
| `path_utils` | `stem_of`, `stem_lower`, `is_md_path`, `is_canvas_path`, `is_drawing_path`, `is_note_path`, `is_pdf_path`, `is_searchable_path`, `mtime_secs`, `parse_frontmatter_timestamps`, `resolve_creation_path`, `PathError` |
| `wikilink`   | `wikilink_target`, `wikilink_target_owned`, `wikilink_alias_and_target_owned` — canonical wikilink target extraction |

## Notes

- **`TypedValue`** — the single internally-tagged value type (ADR-023 Phase 2),
  shared by the frontmatter engine and DQL. `FrontmatterValue` is a type alias
  for it. `yaml_to_typed` classifies strings as wikilink (`Link`), ISO date
  (`Date`), ISO date-time (`DateTime`), or `Text`; `compare_typed`/`type_tier`
  give a canonical total ordering across all types (incl. Date ↔ DateTime
  temporal interop). `Duration` and `Object` are produced only by the DQL
  expression evaluator (`dur()`, `date - date`, `meta()`, object literals);
  YAML decoding never emits them, and `DurationValue::to_text()` is the shared
  DataView-compatible renderer.
- **`Span`** — UTF-16 code-unit offsets (CodeMirror), used for all editor-facing
  locations in `FileMetadata`, `FrontmatterEntry`, and diagnostics.
- **`FileMetadata`** — embeds (`![[image]]`) are separate from links (`[[Note]]`);
  `tasks` and `leaf_kind` are `#[serde(default)]` so old binary caches stay
  deserializable. `leaf_kind` is materialized by `basalt-vault::classify_document`
  (ADR-044); `None` means no document surface (non-document or binary content).
- **`DocumentKind`** — the one Rust authority for the frontend document union
  (`"markdown" | "drawing" | "canvas" | "kanban" | "calendar"`, serde-lowercase +
  `as_str()`); the frontend consumes it and never derives it.
- **`TaskData`** — parsed by `basalt-parser::task_scan` during the ADR-012
  metadata scan; stored in `FileMetadata.tasks`.
- **`AssetInfo` / `FileType`** — the asset *shape* only. Classification
  (`infer_file_type`, `infer_mime_type`), `by_type` placement folders, and MD5
  content hashing stay in `basalt-vault::asset_index` / `basalt-vault::attachment`,
  because they encode engine policy rather than data (§12.9). The app, the
  vault index, and the plugin host all name the type from here — never from a
  vault-internal module path.
- **Search result types** — snippets/highlights; see `basalt-tables` for
  `QueryResult`.

## Documentation

- ADR-015: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../docs/adr/editor/0015-frontmatter-engine.md)
- ADR-023: [Rust Crates Quality Refactor](../../docs/adr/performance/0023-rust-quality.md) — TypedValue collapse, QueryColumnType enum, thiserror errors
- ADR-044: [Leaf Kind Resolution](../../docs/adr/foundations/0044-leaf-kind-resolution.md) — `DocumentKind` wire type, `classify_document`
- ADR-040: [Native Task Management](../../docs/adr/native-features/0040-task-management.md) — `TaskData`/`TaskStatus`/`TaskPriority` (Phase 1)
- ADR-012: [Zero-AST Scanner + SIMD](../../docs/adr/editor/0012-editor-performance.md) — data model consumed by the metadata scan
- ADR-006: [Native Search Architecture — Tantivy + Nucleo](../../docs/adr/search/0006-search-engine.md)