# Search engine

- Status: accepted
- Absorbs: ADR-035

Search is native Rust reached through the host bridge, split into two distinct tools rather than one modal. `⌘O` Quick Switcher scores filenames already held in RAM with `nucleo-matcher` (<16ms); `⌘F` and the sidebar button open one Tantivy full-text modal with BM25 ranking (<150ms at 5k notes, ≤5ms target at 25k). Selecting a result opens the note in the current pane, scrolls to the first match and highlights all matches; no new tab unless `⌘↵`.

Tantivy uses `MmapDirectory` persistence (OS-managed paging, <10ms open) in the OS app-cache dir `app_cache_dir()/search_{:08x}` (flat djb2 hash of the vault path), never in the vault — so no vault-sync exclusion or `.basalt/` ignore file is needed. Writes are incremental and lazy-committed on a 10s idle timer (`IDLE_COMMIT_DELAY`, `flush_if_due`/`flush_pending`), never one `commit()` per autosave; `flush_if_due()` runs before every query. On launch the existing index is loaded and `incremental_reindex` diffs mtimes; on file change the stale doc is deleted and the re-parsed doc added. `search_content`/`search_files` return `FileMatch`es carrying line matches with character-offset highlights and neighbouring context, so a preview needs no second IPC call.

Index schema: `path` (STRING raw, stored — exact deletion key), `title` (en_stem, stored, 3× boost), `body` (en_stem, STORED so snippets read the mmap'd index), `tags` (en_stem — frontmatter + inline `#tag`). Prefix matching is at query time via `FuzzyTermQuery::new_prefix` FST, not edge-ngram. Per word: lowercase → prefix clauses on title (×3)/body/tags, OR across fields, AND across words.

**Invariants:**
- A vault item's index never enters the vault; it lives in app-cache. Index files are never watched or synced.
- Nucleo scores in two stages: Stage 1 `score` with zero heap allocations, Stage 2 `indices` only for the top `limit` with one reusable scratch buffer; bounded Top-K via `select_nth_unstable`/heap (O(N)), never a full 25k-element sort.
- ASCII titles take the zero-copy `Utf32Str::Ascii` fast path in both stages (no UTF-32 decode).
- `search_files` reads only from RAM; no synchronous `flush_best_effort()` may block the query thread on Tantivy segment commits or `fsync`.
- Snippet extraction runs a SIMD Aho-Corasick `is_match` prefilter before allocating any line data; ASCII lines bypass `char_indices` (byte offset equals character offset).
- Highlight spans are sorted and merged into disjoint intervals so no nested `<mark>` is emitted.
- Highlights are strict UTF-16 code-unit offsets matching JS; Unicode highlight drift is not allowed.
- Mega-lines clamp the preview to 100 characters before the first match and 150 after the last, with ellipsis when truncated.
- Prefix expansion is capped for queries under 2 characters (no 1-letter prefix explosion).
- A stale async result is dropped via a monotonic `searchSeq` guard.
- Corrupt segment files are caught and the index auto-rebuilt cleanly.
- Documents deleted while the app was closed are purged: the index is the authority — `TantivyIndex::indexed_paths()` streams the path term dictionary, the caller subtracts the walk and purges the remainder (idempotent). Only cold/reindex/vault-switch lanes pay this; warm boot reconciles via mtimes.
- The preview modal renders lightweight `<mark>` spans during rapid arrow navigation (<50ms between events) and debounces mounting the heavy CodeMirror 6 widgets until the user pauses.
- Tag search is a first-class Tantivy field query, not a grep.

**Rejected — do not reintroduce:**
- `milli` (MeiliSearch engine) — archived as a standalone crate, LMDB-only, no pure-Rust path.
- `simsearch` — n-gram similarity, no BM25, no persistence, poor long-document relevance.
- `sublime_fuzzy` — unmaintained since 2020, superseded by nucleo.
- Tantivy for filenames — segment overhead is worse than direct scoring for <50k strings.
- Edge-ngram tokenization — 5–10× index-size blowup; a two-tokenizer setup has equal complexity and worse size.

**Non-goals:** frontmatter/property search, regex mode (`/pattern/`), and backlink-aware search are not in v1. No range scans over the whole term dictionary.

**Constraints:** Tantivy adds ~2MB to the binary. Nucleo is MPL-2.0 — source disclosure only if the nucleo crate itself is modified; Basalt's own code is unaffected. `SearchState` must be initialized in `AppState` before any search command is callable.
