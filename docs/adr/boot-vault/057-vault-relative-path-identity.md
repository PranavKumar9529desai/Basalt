# ADR-057: Vault-Relative Paths as the Single File Identity

**Decision:** A vault item has one canonical identity: a validated, forward-slash, vault-relative `VaultPath` (for example, `notes/idea.md`). Rust filesystem operations resolve that identity against the active vault root to a temporary `PathBuf`; absolute paths are not a second domain, IPC, workspace, cache, search, or plugin identity. The former `path` + `relPath` model duplicated identity and leaked host-specific paths into UI and persisted data. Existing persisted absolute item paths and absolute-key indexes must be normalized/rebuilt from the active vault before use; paths outside the vault fail closed.

**Status:** Accepted; migration in progress.
**Date:** 2026-10-15
**Extends:** [ADR-056](../cache-storage/056-workspace-database-redb.md) (portable workspace paths), [ADR-052](052-vault-indexing-and-acid-cache.md) (vault index and cache).

**Consequences:** IPC results, tabs, recents, bookmarks, graph/search/DQL keys, plugin ports, watcher events, and tree nodes use the same relative path string. The active vault root remains an OS location and is not a file identity. A vault move or cross-platform open must rebuild derived absolute-key caches/indexes once; note files and relative workspace/bookmark paths remain intact.