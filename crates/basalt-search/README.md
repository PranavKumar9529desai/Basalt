# basalt-search — Native Search & Indexing

Native full-text + fuzzy search. Combines a **persisted Tantivy BM25** index
with a **Nucleo** in-memory fuzzy file-name scorer, plus a lazy/batched commit
policy so indexing never blocks the UI thread.

Depends on `basalt-types` and `basalt-vault` (native indexing), plus
`tantivy`, `nucleo-matcher`, `aho-corasick`, `serde`, and `thiserror`. Native
Rust only — uses the filesystem, no wasm.

## Modules

| Module           | Provides                                                             |
| ---------------- | -------------------------------------------------------------------- |
| `search_state`   | `SearchState` — the app-facing search controller                     |
| `nucleo_scorer`  | `NucleoScorer` — fuzzy file-name matching                            |
| `tantivy`        | `index`, `schema`, `snippets` — the persistent full-text index        |
| `error`          | `SearchError` — Io / Tantivy wrapper (ADR-023)                       |

## Public API

- `SearchError` — thiserror enum (Io/Tantivy variants) wrapping index errors (ADR-023)

### `SearchState`
All note identities passed to search APIs and returned in results are canonical
vault-relative strings with forward slashes. The vault root is joined only for
filesystem operations; Tantivy and Nucleo keys never contain absolute paths.


| Method              | Purpose                                                       |
| ------------------- | ------------------------------------------------------------- |
| `open_or_create(...)` | Open (or build) the on-disk index                            |
| `search_content_with_options(q, limit, opts)` | BM25 full-text content search → `SearchContentResult`    |
| `search_files(q, limit)` | Nucleo fuzzy file-name search → `Vec<FileResult>`           |
| `update_document(path, content, tags)` | Upsert raw file content (app saves); marks the index dirty (lazy commit) |
| `update(path, SearchUpdate)` | Typed seam (ADR-0140 §14): `Prepared { body, kind, tags }` stores an already-projected body verbatim (watcher), `Raw { content, tags }` projects raw content once (app saves) |
| `remove_document(path)` | Remove a doc (lazy commit)                                  |
| `commit()`          | Commit pending changes (+ fsync)                              |
| `flush_if_due()`    | Commit if past the idle delay (`IDLE_COMMIT_DELAY`)           |
| `flush_pending()`   | Force-commit pending changes; every tantivy query calls this first (flush-on-query, ADR-0140 §13) |

### `NucleoScorer`

`new(paths)`, `search(query, limit)`, `add_item(path, title)`,
`remove_item(path)`.

### Lazy-commit policy

Writes are **batched**, never committed per save: updates /
`remove_document` mark the index pending, `flush_if_due()` commits after 10s
idle, and every tantivy query path (`search_content_with_options…`,
`unlinked_candidate_paths`, `indexed_paths`) flushes pending writes itself
before searching — a query never reads uncommitted documents, even under
continuous autosave where the idle timer never becomes due. A background
flusher thread (started from boot in crates/basalt-napi) drains pending
changes to disk. This is deliberate — a Tantivy commit + fsync per autosave would stall
typing.

### Scoped query syntax

Space-separated terms keep the usual document-wide AND behavior. Parenthesized
operators constrain every term inside them to one Markdown scope:

| Query | Match requirement |
| --- | --- |
| `line:(termA termB)` | Both terms occur on one line. |
| `block:(termA termB)` | Both terms occur in one block, split by blank lines or headings. |
| `section:(heading term)` | Both terms occur under the same ATX heading, including its nested headings. |
| `task-todo:term` | `term` occurs in an open task item (`[ ]`, `[/]`, or `[?]`). |
| `task-done:term` | `term` occurs in a closed task item (`[x]` or `[-]`). |

`task-todo:` and `task-done:` without a term find any task in that state.
Task lines are recognized by the same canonical recognizer the parser and
task crate use (`- `, `* `, or `N. ` markers, indented or block-quoted).
Task markers and headings inside fenced code blocks are ignored for task and
section matching. Query terms keep Basalt's prefix matching; `whole_word` and
`case_sensitive` options also apply to scoped terms.

## Documentation

- ADR-006: [Native Search Architecture — Tantivy + Nucleo](../../docs/adr/search/0006-search-engine.md)
- ADR-010: [Benchmark Infrastructure](../../docs/adr/vault-runtime/0010-benchmarks.md)
