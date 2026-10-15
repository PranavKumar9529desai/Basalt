# basalt-parser — Metadata Scanning & Structured Parsing

Scans markdown **without building an AST**: extracts frontmatter, links,
embeds, tags, headings, block IDs, and task lines straight from raw bytes
(ADR-034 zero-AST scanner), parses typed YAML frontmatter with UTF-16 span
annotation (ADR-015), performs surgical wikilink/path rewriting for note,
folder, and asset renames (ADR-016), and provides the DQL query grammar
(ADR-020/028). There is no CommonMark renderer here — this crate never
produces a `MarkdownNode` AST or HTML.

Every scanner ships as an ASCII fast path (byte offsets = UTF-16 code units;
SIMD + memchr, zero allocation) and a Unicode fallback that streams a
`SpanCursor` for byte↔UTF-16 translation. The duplication is deliberate — the
ASCII tier must stay a clean hot loop (ADR-034).

Dependencies: `basalt-types`, `ropey`, `memchr`, `serde_yaml_ng`, `nom`,
`thiserror`, `chrono`. Pure native Rust (no wasm); consumed by `basalt-vault`
(indexing), `basalt-tables` (DQL execution), the Tauri backend (frontmatter
commands, asset reorganize), and `frontmatter-wasm` (wasm bridge).

| Module         | Provides                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `metadata`     | `extract_metadata(input) -> FileMetadata` — zero-AST scanner for links (including local inline Markdown `.md` destinations), embeds, tags, headings, block IDs, and tasks, in ASCII/Unicode tiers |
| `frontmatter`  | `parse_frontmatter(input) -> FrontmatterModel` — typed YAML frontmatter with diagnostics + UTF-16 spans (ADR-015); internal `walk::collect_frontmatter_refs` promotes frontmatter links/tags/aliases to graph refs |
| `link_rewrite` | `rewrite_wikilinks`, `rewrite_wikilinks_path`, `rewrite_wikilinks_asset`, `scan_wikilinks`, `normalize_target` with `NoteRename`, `PathRename`, `AssetRename`, `WikilinkSpec` (ADR-016) |
| `task_scan`    | Checkbox task lines plus signifiers (priority, dates, recurrence, IDs, dependencies) fused into the metadata pass (ADR-040 Phase 1). The module is `pub`, its functions are `pub(crate)` |
| `utf16`        | `SpanCursor` — zero-allocation streaming byte→UTF-16 cursor for the Unicode scan tier; `TextDocument` — ropey-backed byte↔UTF-16 conversion |
| `query`        | DQL grammar — nom parser → `QueryPlan` + full AST (ADR-020, ADR-021)                                        |

## Public API

- `extract_metadata` — fast **zero-AST** extraction of `FileMetadata`
  (frontmatter, tags, links, embeds, headings, block IDs, tasks) — the
  indexing hot path for `basalt-vault`
- `parse_frontmatter` — typed YAML frontmatter with diagnostics + UTF-16 spans
- `parse_query` — DQL grammar → `QueryPlan` (ADR-020); `query` re-exports the
  full AST (`Expr`, `DataCommand`, `SourceFilter`, …) consumed by
  `basalt-tables`
- `rewrite_wikilinks` / `rewrite_wikilinks_path` — surgical wikilink rewriting
  for note renames (`NoteRename`) and folder renames (`PathRename`)
- `basalt_parser::link_rewrite::rewrite_wikilinks_asset` — asset moves
  (`AssetRename`). Not re-exported at the crate root; import the module path
- `scan_wikilinks` / `normalize_target` — the crate's single wikilink grammar,
  reused by the frontmatter walker and matching the graph resolver's
  normalized link forms
- `scan_markdown_link` / `markdown_note_target` — inline Markdown note destination scanning used by linked mentions
- `TextDocument`, `SpanCursor` — byte↔UTF-16 offset conversion (span
  correctness for CodeMirror)

## Benchmarks

`benches/parse_metadata.rs` (criterion): `extract_metadata` and
`parse_frontmatter` against synthetic 1k- and 25k-note fixtures — per
ADR-005/020, the 25k tier is the real target.

## Documentation

- ADR-015: [Frontmatter Engine — Structured, Typed, First-Class Properties](../../docs/adr/015-frontmatter-engine.md)
- ADR-016: [Inline Note Title + Rename](../../docs/adr/016-inline-title-rename.md)
- ADR-020: [DQL Query Engine](../../docs/adr/020-dql-query-engine.md) — `query` module grammar
- ADR-021: [DQL Aggregation](../../docs/adr/021-dql-aggregation.md)
- ADR-034: [Zero-AST Scanner + SIMD](../../docs/adr/034-zero-ast-parser-simd-optimization.md) — ASCII/Unicode scan tiers
- ADR-040: [Native Task Management](../../docs/adr/040-native-task-management-system.md) — task scanning (Phase 1)
