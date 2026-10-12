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

| Method              | Purpose                                                       |
| ------------------- | ------------------------------------------------------------- |
| `open_or_create(...)` | Open (or build) the on-disk index                            |
| `search_content_with_options(q, limit, opts)` | BM25 full-text content search → `SearchContentResult`    |
| `search_files(q, limit)` | Nucleo fuzzy file-name search → `Vec<FileResult>`           |
| `update_document(path, content, tags)` | Upsert a doc; marks the index dirty (lazy commit) |
| `remove_document(path)` | Remove a doc (lazy commit)                                  |
| `commit()`          | Commit pending changes (+ fsync)                              |
| `flush_if_due()`    | Commit if past the idle delay (`IDLE_COMMIT_DELAY`)           |
| `flush_pending()`   | Force-commit pending changes (called before every query)      |

### `NucleoScorer`

`new(paths)`, `search(query, limit)`, `add_item(path, title)`,
`remove_item(path)`.

### Lazy-commit policy

Writes are **batched**, never committed per save: `update_document` /
`remove_document` mark the index pending, `flush_if_due()` commits after 10s
idle, and `flush_pending()` forces a commit before any query so results are
always current. A background flusher thread (started from boot in src-tauri) drains pending
changes. This is deliberate — a Tantivy commit + fsync per autosave would stall
typing.

## Documentation

- ADR-006: [Native Search Architecture — Tantivy + Nucleo](../../docs/adr/006-native-search-architecture.md)
- ADR-010: [Benchmark Infrastructure](../../docs/adr/010-benchmark-infrastructure.md)
