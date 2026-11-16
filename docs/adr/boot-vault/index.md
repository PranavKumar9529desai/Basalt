# Boot Vault ADRs

| ADR | Decision |
|---|---|
| [007](007-rust-crate-restructure.md) |  |
| [010](010-benchmark-infrastructure.md) |  |
| [038](038-instant-two-tier-boot-and-decoupled-indexing.md) |  |
| [052](052-vault-indexing-and-acid-cache.md) |  |
| [054](054-boot-stage-readiness.md) |  |
| [057](057-vault-relative-path-identity.md) |  |
| [064](064-workspace-root-switch-lifecycle.md) |  |
| [065](065-core-architectural-primitives-and-vault-session.md) | Core architectural primitives: VaultSession container, pointer-swap RCU & GenerationToken |
| [070](070-coalesced-watcher-batch-sink-and-transaction-choke.md) | Coalesced watcher batch sink: 1-pass Rayon + 1 ACID transaction fsync replaces 200 serialized fsyncs |
| [071](071-depth-bounded-preorder-tree-traversal.md) |  |
| [074](074-windowed-tree-projection-and-memory-optimization.md) | Windowed tree projection: deletes 25k FileNode mappings, drops heap bloat from 45MB to <2MB |
| [075](075-boot-pipeline-optimization.md) |  |
| [079](079-filemetadata-layout-and-write-only-span-removal.md) | `FileMetadata` layout: drop write-only spans, box frontmatter, compact containers (360 → 80 B/note) |
| [080](080-frontmatter-interned-encoded-storage.md) | Frontmatter storage: append-only interned pool + per-note encoded blob instead of a resident YAML DOM (**proposed — not implemented**) |
| [081](081-zero-leak-entry-graph-and-zero-wait-ipc-boot.md) |  |
| [083](083-obsidian-config-import-onboarding.md) | Two-tier settings (`config.json` ⊕ `WorkspaceDb::vault_settings`, `scope` per setting) + Obsidian config import: pure crate, thin commands, after settle, one toast |
| [107](107-vault-change-journal-and-derived-state-revisions.md) | Vault change journal + derived-state revisions: one closed family set, `vault://data-changed`, `RevisionStore`/`ConvergingQueries`/`useVaultQuery`, and one frontmatter validity predicate |
