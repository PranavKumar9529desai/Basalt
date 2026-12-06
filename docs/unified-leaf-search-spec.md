# Unified Leaf Search & Cross-Leaf Highlighting Spec

Canonical ADR: [`docs/adr/search/0127-unified-leaf-search-and-highlighting.md`](adr/search/0127-unified-leaf-search-and-highlighting.md)  
Glossary terms: `text extractor`, `query matcher`, `search anchor`, `leaf search target` in [`GLOSSARY.md`](../GLOSSARY.md)

## 1. Problem & Root Causes

1. **Tall heading highlight slab & wrong-word highlight**: `buildDecorations` (`apps/desktop/src/renderer/features/search/lib/preview/decorations.ts`) paints a full-line background fill (expanding across H1 padding), while `search.rs` fabricates a title hit with `line_number = 1`. The preview applies title-relative character offsets to line 1 of the body (`# Interactive Tables Test Suite` → `"acti"`), and `flattenMatchRows` silently drops the real line-1 hit due to `(path, 1)` key collision.
2. **Mismatched highlighters**: Vault search uses Tantivy (prefix + `en_stem` + 1-typo), `snippets.rs` uses literal Aho-Corasick, and result rows (`SearchResultRows.tsx`, `DockSearch.tsx`) discard backend highlights and run `HighlightedText`'s fuzzy subsequence over the whole query string.
3. **Divergent extraction paths**: Boot (`basalt-vault/src/indexer.rs`) and watcher/write (`basalt-search/src/search_state.rs`) extract text differently for Kanban, risk double-extracting Canvas on external edits, throw away PDF page numbers via `joined_text()`, mislabel PDFs as `DocumentKind::Markdown`, and block plugin leaves behind a closed 5-variant enum.
4. **No cross-leaf target contract**: Opening or previewing Canvas/Kanban/Drawing/Calendar/PDF/Plugin leaves relies on `pickFocus` string-matching heuristics (`packages/views/src/lib/preview-focus.ts`) and has no unified way to highlight a word or sentence across all open leaves.

_Explicitly out of scope / preserved_: `@codemirror/search` (`Ctrl+F` / `Cmd+H` single-file Find & Replace) and `nucleo` (Quick Switcher / `[[` Suggest / Command Palette) keep their own matching engines.

---

## 2. Architecture & Module Contracts

### Phase 1: Behavioral Probes (Failing-Then-Passing Regression Suite)
Add failing tests proving:
- Title hit (`Anchor::Title`) does not collide with or drop `Anchor::Line { line: 1 }` and does not apply title offsets to body line 1.
- Watcher vs. boot extraction produces identical units for Canvas, Kanban, Drawing, Calendar, and PDF.
- Non-BMP (emoji) prefix produces exact UTF-16 `Range` offsets.

### Phase 2: `Text Extractor` (`crates/basalt-doc-text`)
- Interface: `pub fn project(path: &VaultPath, source: Source<'_>) -> Extraction`
- Open `LeafType` (`Markdown`, `Canvas`, `Drawing`, `Kanban`, `Calendar`, `Pdf`, `Office`, `Custom(String)`).
- `SearchAnchor`: `Title`, `Property { key }`, `Line { line }`, `Page { page, line }`, `Node { id }`, `Edge { id }`, `Element { id }`, `Card { id }`, `Lane { id }`, `Custom { leaf, id }`.
- Invariants: `Unit.text` is verbatim (never cleaned/truncated); pure (no I/O or logging); never unwinds (`catch_unwind` -> `SkipReason`).
- Both `basalt-vault/src/indexer.rs` and `basalt-search/src/search_state.rs` call `project()`.

### Phase 3: `Query Matcher` (pure-Rust crate + WASM build)
- Interface: `compile(input, opts) -> Result<Matcher, QueryError>` with `Matcher::find(&self, text: &str) -> Vec<Range>` (UTF-16 offsets).
- Supports `MatcherInput::Query(ParsedQuery)` (Tantivy-aligned: terms, quoted phrases, `en_stem`, prefix, 1-typo for 4+ chars, `Aa`/`W`/regex; ignores structural/negated clauses while keeping `#tag` for `tag:` clauses) and `MatcherInput::Literal(String)` (exact word/sentence).
- Owns the canonical tokenizer registered as Tantivy's `en_stem` analyzer.

### Phase 4: `SearchIndex` Hit Model (`crates/basalt-search`)
- Keep one Tantivy doc per file with a stored `anchors` table; bump schema version and trigger clean reindex.
- `SearchHit { anchor: SearchAnchor, ranges: Vec<Range>, snippet: Snippet }` where `ranges` are in unit coordinates and `snippet` is pre-cleaned/pre-clipped in Rust with its own display `ranges`.
- Result rows (`SearchResultRows.tsx`, `DockSearch.tsx`) render `snippet.text` and `snippet.ranges` directly.

### Phase 5: `Leaf Search Target` & `matchHighlight` (`packages/editor` + `packages/views`)
- `LeafSearchTarget`: `{ reveal(focus: SearchFocus): void; highlight(matcher: TextMatcher | null): void }`.
- Markdown `matchHighlight` CodeMirror extension: **2px accent left rail sized to the text line + tight word-hugging pills** (no full-line background fill), viewport-bounded with time-sliced scanning.
- Adapters for Markdown, Canvas (node ring + text mark), Kanban (card), Drawing (element), Calendar (event), PDF (`#page=N` + text layer), and Plugin iframe (`postMessage`).
- Ephemeral in-memory cross-leaf highlight controller syncing mounted and newly opened leaves until explicitly cleared (`Escape` / clear action).
- Route both `SearchModal` preview and "open result in tab/split" through `reveal(focus)`.

### Phase 6: WASM Plugin `project-text` Seam (`apps/plugins/host` + `sdk`)
- Add `export project-text: func(path: string, bytes: list<u8>) -> list<text-unit>` to the plugin WIT.
- Enforce per-file wasmtime fuel/epoch timeout + memory cap; traps/timeouts become `SkipReason::PluginError`.
- Fallback for plugins without `project-text`: line units if valid UTF-8 text, otherwise unindexed.

---

## 3. Required Deletions (Same Change, No Legacy Adapters)
- `prepare_document_search_body`, `extract_kanban_text`, `extract_tldraw_text` (moved into drawing adapter), `joined_text`, and `canvas_anchor` command.
- `TermMatcher` (Aho-Corasick) and `retain_whole_word_highlights` in `snippets.rs`.
- Title-synthesis heuristic (`line_number = 1`, `heading = "Title"`), `lineNumber = 0` tag/property placeholder, `LineMatch.contextBefore/After`, `flattenMatchRows` dedupe.
- `cleanMarkdownSnippet` and `HighlightedText` fallback on search content rows (`QuickSwitcher` / `PickerRow` / `CommandItemRow` keep `HighlightedText`).
- `buildDecorations` (`decorations.ts`), `pickFocus` (`preview-focus.ts`), `cleanCalendarHit`, `matchText` props.

---

## 4. Verification & Benchmarks
- `bun run lint`, `bun run lint:rust`, `cd apps/desktop && bun run typecheck`, bounded unit/integration tests per phase.
- 25k-note benchmark gate: search p95, index time, and index size (including stored `anchors` table) must not regress against baseline.
