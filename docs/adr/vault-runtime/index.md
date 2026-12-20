# Vault Runtime ADRs

| ADR | Decision |
| --- | --- |
| [0007](0007-crate-structure.md) | Hyphenated Rust crates, one responsibility each |
| [0010](0010-benchmarks.md) | Criterion benches at 5k/25k notes; no performance by feel |
| [0038](0038-boot-pipeline.md) | Two-tier boot, generationed `BootStage`, RCU session, early IPC |
| [0052](0052-vault-storage.md) | Path identity, redb cache, compact metadata, interned frontmatter |
| [0071](0071-tree-rendering.md) | Depth-bounded traversal + windowed projection for 25k nodes |
| [0083](0083-config-import.md) | Rust-owned plan, two-tier settings, default-only revert |
| [0107](0107-change-propagation.md) | Coalesced watcher → one publisher → store-owned derived state |
| [0143](0143-unified-note-mutation-and-batch-write-lane.md) | One note mutator, one batch write lane, session-owned Base deltas |
