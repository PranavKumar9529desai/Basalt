# Unified leaf search and cross-leaf highlighting

- Status: accepted
- Extends: [ADR-0006](0006-search-engine.md)

Vault content search, snippet extraction, result-row emphasis, preview reveal, and cross-leaf highlighting previously operated as four disconnected matchers with two divergent text-extraction paths and no typed hit address (`LineMatch.lineNumber` was overloaded for title hits as `1` and tag/property hits as `0`). We unify them around four deep modules while keeping `@codemirror/search` (`Ctrl+F` / `Cmd+H` single-file Find & Replace) and `nucleo` (Quick Switcher / `[[` Suggest / Command Palette) completely independent.

## Decisions

1. **Text Extractor (`basalt-doc-text` → `project(path, source) -> Extraction`)**:
   - Every searchable leaf—built-in (`Markdown`, `Canvas`, `Drawing`, `Kanban`, `Calendar`, `Pdf`, `Office`) and WASM plugin (`project-text` WIT export with a per-file fuel/time and memory cap)—emits verbatim `(SearchAnchor, text)` units.
   - Replaces the closed 5-variant `DocumentKind` on the search path with an open `LeafType`, fixing PDF/Office misclassification and unifying boot (`basalt-vault`) and watcher/write (`basalt-search`) indexing on one path.
2. **Query Matcher (pure-Rust crate + WASM build)**:
   - Owns the canonical tokenizer shared with Tantivy's `en_stem` analyzer and implements both `query` mode (Tantivy-aligned terms, quoted phrases, stems, prefixes, 1-typo fuzzy for 4+ chars, `Aa`/`W`/regex; ignoring structural/negated clauses) and `literal` mode (exact word/sentence).
   - Emits **UTF-16 code-unit offsets** directly so JS, CodeMirror, and DOM consumers never drift on non-BMP characters.
3. **Search Hit & Anchor Model (`basalt-search`)**:
   - Keeps one Tantivy document per file with a stored `anchors` table (per-unit Tantivy documents deferred unless 25k-note benchmarks require them).
   - `SearchHit { anchor, ranges, snippet }` separates unit-coordinate `ranges` from pre-cleaned, pre-clipped display `snippet` ranges. `Anchor::Title` is distinct from `Anchor::Line { line: 1 }`.
4. **Leaf Search Target (`packages/views` + `packages/editor`)**:
   - Every leaf registers `reveal(focus)` and `highlight(matcher | null)`, used identically by the search preview, "open result in tab/split", and an ephemeral in-memory cross-leaf highlight controller.
   - Markdown uses a shared `matchHighlight` CodeMirror extension rendering a **2px accent left rail sized to the text line + tight word-hugging pills** (no full-line background fill, fixing the tall heading slab). `Ctrl+F` Find & Replace keeps its own `@codemirror/search` engine.

## Consequences

- Index schema bumps version and triggers a clean reindex on first boot.
- Deleted on adoption: synthetic title `line_number = 1`, `lineNumber = 0` placeholders, `flattenMatchRows` dedupe, `cleanMarkdownSnippet`, `HighlightedText` fuzzy fallback on search rows, `pickFocus` / `preview-focus.ts`, `buildDecorations`, `prepare_document_search_body`, `extract_kanban_text`, `joined_text`, and `canvas_anchor`.
