# Cache Storage ADRs

| ADR                                                                     | Decision                                                                                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [056](056-workspace-database-redb.md)                                   |                                                                                                             |
| [063](063-atomic-write-choke-point-contract.md)                         |                                                                                                             |
| [067](067-in-memory-config-cache-and-autosave-latency.md)               | In-memory ConfigCache: parking_lot::RwLock on AppState eliminates 300ms autosave disk I/O                   |
| [068](068-bounded-media-server-pool-and-socket-timeouts.md)             | Superseded stub: the loopback media server was replaced by Electron's `asset://` protocol                   |
| [069](069-read-lock-search-concurrency-and-preemption.md)               | Read-lock search concurrency: thread-local matchers eliminate write lock, sequence preemption drops latency |
| [072](072-graph-snapshot-cache-and-async-delivery.md)                   |                                                                                                             |
| [073](073-active-document-mutation-coordinator.md)                      |                                                                                                             |
| [078](078-app-event-bridge-centralized-ipc-bus-and-event-coalescing.md) | AppEventBridge: centralized host IPC hub, generation-aware filtering, and coalesced event batching          |
