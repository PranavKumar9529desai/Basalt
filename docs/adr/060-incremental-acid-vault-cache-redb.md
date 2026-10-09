# ADR-060: Incremental ACID Vault Cache (`VaultDb` with `redb`)

- **Status:** Accepted & Implemented (2026-10-06)
- **Extends / Replaces:** [ADR-042](042-vault-parallel-indexing.md) §Superseded (monolithic bincode dump), [ADR-046](046-instant-two-tier-boot-and-decoupled-indexing.md) (two-tier boot)
- **Layer:** `crates/basalt-vault` (`db.rs`) & `apps/tauri/src-tauri` (`core/cache.rs`, `core/indexing.rs`, `commands/files.rs`)

---

## Context

In [ADR-042](042-vault-parallel-indexing.md) (2026-09-09 revision, superseded 2026-10-06), Basalt serialized the entire in-memory `Vault` into a monolithic `.bincode` binary file.

At super-large vault scale (≥25,000 notes):

1. **Save Bottleneck**: On every single editor autosave or file write, the entire 25,000-note vault (~29 MB) was re-serialized and rewritten to disk via a `.tmp -> .bincode` file rename.
2. **Concurrent Write Collisions**: If multiple background agents or tasks modified notes simultaneously, atomic rename operations raced, causing high I/O churn on Linux/macOS and `ERROR_SHARING_VIOLATION` errors on Windows.
3. **Boot Allocation Overhead**: Deserializing a 29 MB monolithic structure required allocating >1.2 million individual heap objects (`malloc` calls for every `String`, `Vec`, and map entry), incurring a ~1.7-second delay on warm boot.

### Evaluated Alternatives

- **`rkyv` (Zero-copy serialization)**: Rejected due to type proliferation (`Archived*`), lifetime contagions, API churn, and validation traversal costs (~300ms–600ms) on 25MB buffers unless unsafe.
- **`memmap2` (Memory-mapped cache)**: Rejected due to cross-platform risks: `SIGBUS` crashes on Unix if files are truncated externally, and kernel file locks on Windows preventing atomic file replacements.

---

## Decision

Adopt **`redb`** (embedded, pure-Rust, transactional key-value store) as Basalt's persistent cache engine (`VaultDb`).

### 1. Storage Location

To maintain 100% Obsidian interoperability, the database is stored strictly outside the vault in the OS application cache directory:

- Linux: `~/.cache/basalt/<vault-hash>.redb`
- macOS: `~/Library/Caches/com.basalt.app/<vault-hash>.redb`
- Windows: `%LOCALAPPDATA%\basalt\cache\<vault-hash>.redb`

### 2. Table Schema

The database uses six typed tables:

- `meta_version`: `&str -> u32` (detects schema changes and triggers self-healing recreations).
- `mtimes`: `&str -> u64` (enables instant ~5ms disk reconciliation without parsing note bodies).
- `notes_metadata`: `&str -> &[u8]` (per-note Bincode metadata, deserialized on demand).
- `edges_forward`: Multimap `&str -> &str` (`src_path -> dst_path`).
- `edges_back`: Multimap `&str -> &str` (`dst_path -> src_path`).
- `tags_docs`: Multimap `&str -> &str` (`tag -> doc_path`).

### 3. Incremental Single-Note Writes

`save_note` writes only the modified note's row, forward edges, and tags in an ACID transaction:

- **Cost**: `<0.2ms` and `<1 KB` written to disk (down from 29 MB).
- **Concurrency**: Fully safe under multi-agent / background edits.

### 4. Graph & Boot Query Improvements

- **Local Graph**: 1-hop and 2-hop neighborhood queries (`get_local_graph`) run via B-tree range scans in `<0.05ms` without scanning 25,000 unrelated notes.
- **Global Edges**: Streamed directly via `get_all_edges` without allocating intermediate graph structs.
- **Boot Hydration**: `VaultDb::populate_vault` from the `cache-loader` background thread (ADR-046 Mode 1) — the command path only runs a cheap header check (`has_valid_cache`), so warm boot TTI stays under 100 ms.

---

## Consequences

- **Positive:**
  - Zero 29MB monolithic file rewrites on editor autosaves.
  - Sub-millisecond save latency with complete crash-safety (ACID transactions).
  - No platform-dependent locking issues (`SIGBUS`, Windows sharing violations).
  - 100% Obsidian vault compatibility preserved.
- **Negative:**
  - Adds `redb` (`~2.6`) as a dependency to `crates/basalt-vault`.
