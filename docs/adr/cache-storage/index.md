# Cache Storage ADRs

| ADR | Decision |
| --- | --- |
| [0056](0056-workspace-persistence.md) | Authoritative redb `WorkspaceDb`, typed snapshots, `VaultPath` identity, in-memory config cache — amended by [0152](0152-workspacedb-persistence-authority.md) (snapshot v5, bookmarks, settings schema) |
| [0063](0063-write-choke-point.md) | Four-step self-write → I/O → index → rollback contract for all note/asset writes |
| [0069](0069-read-concurrency.md) | Read-lock search with sequence preemption, revision-keyed graph cache, live-document edit routing |
| [0152](0152-workspacedb-persistence-authority.md) | redb `WorkspaceDb` canonical for vault state (workspace v5, bookmarks, settings, view state, snippets, tags), Rust settings schema + lossless scope migration, no generic frontend caches, write-lane delete/rename |
