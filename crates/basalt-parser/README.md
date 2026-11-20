# basalt-parser — Metadata Scanning & Structured Parsing

Scans markdown **without building an AST**: extracts frontmatter, links,
embeds, tags, and task lines straight from raw bytes (ADR-034 zero-AST
scanner), parses typed YAML frontmatter with UTF-16 span annotation (ADR-015),
performs surgical wikilink/path rewriting for note, folder, and asset renames
(ADR-016), and provides the DQL query grammar (ADR-020/028). There is no
CommonMark renderer here — this crate never produces a `MarkdownNode` AST or
HTML.

The body scan is a single byte-offset pass using `memchr`; fenced code blocks
are skipped, because example text in a snippet is not metadata. The old
ASCII/Unicode tier split existed only to produce editor spans, which were
write-only and were removed (ADR-052) — `SpanCursor` survives only for
frontmatter spans, which the editor does consume.

Dependencies: `basalt-types`, `memchr`, `serde_yaml_ng`, `nom`, `thiserror`,
`chrono`. Pure native Rust (no wasm); consumed by `basalt-vault` (indexing),
`basalt-tables` (DQL execution), the native command layer (frontmatter commands,
asset reorganize), and `frontmatter-wasm` (wasm bridge).

| Module         | Provides                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `metadata`     | `extract_metadata(input) -> FileMetadata` — zero-AST scanner for links (including local inline Markdown `.md` destinations), embeds, tags, and tasks, in one byte-offset pass that skips fenced code blocks |
| `frontmatter`  | `parse_frontmatter(input) -> FrontmatterModel` — typed YAML frontmatter with diagnostics + UTF-16 spans (ADR-015); internal `walk::collect_frontmatter_refs` promotes frontmatter links/tags/aliases to graph refs |
| `link_rewrite` | `rewrite_wikilinks`, `rewrite_wikilinks_path`, `rewrite_wikilinks_asset`, `scan_wikilinks` with `NoteRename`, `PathRename`, `AssetRename`, `WikilinkSpec` (ADR-016). Link identity itself comes from `basalt_types::link_key` |
| `task_scan`    | Checkbox task lines plus signifiers (priority, dates, recurrence, IDs, dependencies) fused into the metadata pass (ADR-040 Phase 1). The module is `pub`, its functions are `pub(crate)` |
| `utf16`        | `SpanCursor` — zero-allocation streaming byte→UTF-16 cursor for frontmatter spans. Internal (`mod`, not `pub mod`) |
| `query`        | DQL grammar — nom parser → `QueryPlan` + full AST (ADR-020, ADR-021)                                        |

## Public API

- `extract_metadata` — fast **zero-AST** extraction of `FileMetadata`
  (frontmatter, tags, links, embeds, tasks) — the indexing hot path for
  `basalt-vault`
- `parse_frontmatter` — typed YAML frontmatter with diagnostics + UTF-16 spans
- `parse_query` — DQL grammar → `QueryPlan` (ADR-020); `query` re-exports the
  full AST (`Expr`, `DataCommand`, `SourceFilter`, …) consumed by
  `basalt-tables`
- `rewrite_wikilinks` / `rewrite_wikilinks_path` — surgical wikilink rewriting
  for note renames (`NoteRename`) and folder renames (`PathRename`)
- `basalt_parser::link_rewrite::rewrite_wikilinks_asset` — asset moves
  (`AssetRename`). Not re-exported at the crate root; import the module path
- `scan_wikilinks` — the crate's single wikilink grammar, reused by the
  frontmatter walker. Matching a scanned target to a file is **not** this
  crate's job: `basalt_types::link_key` owns the spelling table
  (`normalize_link_target` + `link_keys`), so rename rewriting, backlinks and
  the renderer's tree index all agree on what names a file
- `scan_markdown_link` / `markdown_note_target` — inline Markdown note destination scanning used by linked mentions
- `SpanCursor` — byte→UTF-16 offset conversion, internal to frontmatter span generation

## Benchmarks

`benches/parse_metadata.rs` (criterion): `extract_metadata` and
`parse_frontmatter` against synthetic 1k- and 25k-note fixtures — per
ADR-005/020, the 25k tier is the real target.

## Documentation

- ADR-015: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../docs/adr/editor/015-frontmatter-engine.md)
- ADR-016: [Inline Note Title + Rename](../../docs/adr/editor/016-inline-title-rename.md)
- ADR-020: [DQL Query Engine](../../docs/adr/native-features/020-dql-query-engine.md) — `query` module grammar
- ADR-021: [DQL Aggregation](../../docs/adr/native-features/021-dql-aggregation.md)
- ADR-034: [Zero-AST Scanner + SIMD](../../docs/adr/editor/034-zero-ast-parser-simd-optimization.md) — ASCII/Unicode scan tiers
- ADR-040: [Native Task Management](../../docs/adr/native-features/040-native-task-management-system.md) — task scanning (Phase 1)
