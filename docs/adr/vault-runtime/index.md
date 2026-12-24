# Vault Runtime ADRs

| ADR | Decision |
| --- | --- |
| [0007](0007-crate-structure.md) | Hyphenated Rust crates, one responsibility each |
| [0010](0010-benchmarks.md) | Criterion benches at 5k/25k notes; no performance by feel |
| [0038](0038-boot-pipeline.md) | Two-tier boot, generationed `BootStage`, RCU session, early IPC — runtime ownership amended by [0149](../foundations/0149-imperative-host-vault-runtime-app-api.md)/[0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md) |
| [0052](0052-vault-storage.md) | Path identity, redb cache, compact metadata, interned frontmatter — amended by [0152](../cache-storage/0152-workspacedb-persistence-authority.md) (no generic frontend cache) |
| [0071](0071-tree-rendering.md) | Depth-bounded traversal + windowed projection for 25k nodes — amended by [0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md) (columnar `VaultTreeIndex`) |
| [0083](0083-config-import.md) | Rust-owned plan, two-tier settings, default-only revert — amended by [0152](../cache-storage/0152-workspacedb-persistence-authority.md) (generated scope schema) |
| [0107](0107-change-propagation.md) | Coalesced watcher → one publisher → store-owned derived state — amended by [0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md) (v5 direct events/fencing) |
| [0143](0143-unified-note-mutation-and-batch-write-lane.md) | One note mutator, one batch write lane, session-owned Base deltas — amended by [0152](../cache-storage/0152-workspacedb-persistence-authority.md) (delete/rename commits) |
| [0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md) | v5 direct wire replacing v4, Rust-owned framing/errors/`(coreInstanceId, vaultEpoch)`, direct-port events + Main lifecycle channel, generated binary-body `open_note_bundle`, versioned columnar `VaultTreeIndex` |
