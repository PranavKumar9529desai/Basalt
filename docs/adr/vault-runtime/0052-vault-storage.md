# Vault storage

> **Amended by [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> reusable frontend caching is deleted and stays in Rust `VaultDb`/`WorkspaceDb`/
> Moka/Tantivy; `VaultDb` remains a disposable derived cache. Path identity and
> metadata storage rules stand.

- Status: accepted
- Absorbs: ADR-057, ADR-079, ADR-080

A vault item has one identity: a validated, forward-slash, vault-relative `VaultPath` (e.g. `notes/idea.md`). Absolute paths are temporary OS resolutions via `basalt_types::path_utils::canonicalize`, never a second identity in IPC, tabs, bookmarks, graph/search keys or plugin ports.

Vault indexing state is persisted in `redb` (`VaultDb`); the in-memory note graph is the authoritative index, so the build path does no synchronous existence checks. This replaced the earlier `BSLT` bincode dump and absorbed the indexing half of ADR-042. Writes are incremental per note.

The cache lives outside the vault (`~/.cache/basalt`, `~/Library/Caches/com.basalt.app`, `%LOCALAPPDATA%\basalt\cache`) so vaults stay 100% Obsidian-interoperable. `rkyv` was rejected for `Archived*` type proliferation and validation cost; `memmap2` for `SIGBUS` on truncation and Windows file locks.

`FileMetadata` boxes frontmatter and drops five write-only span fields and their producers, shrinking it from ~360 B to ~80 B per note. `Box` is transparent to bincode and JSON, so the on-disk cache format is unchanged. The same scan-path change fixed four parsing bugs: fenced code blocks are no longer scanned as note text, links in task lines and headings are retained, and escaped `\![[x]]` is a plain link.

Frontmatter is stored as a vault-scoped append-only interned pool plus a per-note encoded blob, not a resident YAML DOM; projected decoding serves DQL filters.

**Invariants:**
- Pool ids are never removed or reused; a pool entry and every blob referencing it commit in the same redb transaction.
- A blob referencing `id >= pool.len()` marks the note unindexed and triggers reindex (fail loud, self-heal); the pool is mutated only through the single ingestion path.
- The blob has its own `BLOB_VERSION`, independent of `DB_VERSION`.
- Malformed YAML stores no frontmatter, but the note is still indexed (path, tags, links, tasks, leaf kind) with no error.
- Note text on disk remains the only source of truth; pool and blob are a derived, rebuildable index.
- Change tracking adds no `FileMetadata` fields — the journal and revisions live on `Vault`/the session, so the 80-byte budget holds. The journal records family masks, not YAML payloads.

**Non-goals:** no pool compaction, no type coercion of property values, no changes to `TypedValue`, `TaskData` or note files.
