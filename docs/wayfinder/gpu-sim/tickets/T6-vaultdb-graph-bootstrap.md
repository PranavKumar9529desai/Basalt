# T6: VaultDb → Graph Scene Bootstrap

- **Type**: research
- **Status**: closed
- **Blocked by**: —

## Question

How does the graph scene get built from the redb VaultDb (ADR-060) today, and is there anything in that load path that should change or stay guarded when the sim moves to GPU?

## Resolution

`get_graph` (ADR-060) builds the binary snapshot from the redb VaultDb; nothing in the graph scene path changed — the GPU sim only replaces the worker's per-frame positioning. VaultDb remains the load-path optimization; sim and DB are orthogonal. No regression expected in boot/note-open; confirmed by `[graph:frame]` first-frame log on sim path (first `readPositions` after build).
