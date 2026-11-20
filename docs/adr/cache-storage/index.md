# Cache Storage ADRs

| ADR | Decision |
| --- | --- |
| [0056](0056-workspace-persistence.md) | Authoritative redb `WorkspaceDb`, typed snapshots, `VaultPath` identity, in-memory config cache |
| [0063](0063-write-choke-point.md) | Four-step self-write → I/O → index → rollback contract for all note/asset writes |
| [0069](0069-read-concurrency.md) | Read-lock search with sequence preemption, revision-keyed graph cache, live-document edit routing |
| [0078](0078-event-bridge.md) | One IPC ingress, zero-leak subscribers, generation filtering, 16 ms coalescing, store/view split |
