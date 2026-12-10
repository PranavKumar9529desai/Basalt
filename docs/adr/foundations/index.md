# Foundations ADRs

| ADR | Decision |
| --- | --- |
| [0005](0005-frontend-fundamentals.md) | Single state-driven route, Zustand one store per feature, TS owns UI / Rust owns compute |
| [0011](0011-workbench-registry.md) | Shell renders from one viewRegistry; features and plugins contribute via registration |
| [0030](0030-settings-system.md) | Registry + declarative settings, Obsidian layout parity, three persistence tiers |
| [0041](0041-clipboard-service.md) | One shared clipboard service, MIME-dispatched paste, one undo step, main-process reads |
| [0044](0044-leaf-kind-resolution.md) | One Rust classifier, index-time `leaf_kind`, frontend consumes indexed truth |
| [0088](0088-dataflow.md) | Unified transactional workspace store, micro-selectors, canonical path authority, two-tier durability |
| [0090](0090-workspace-lifecycle.md) | Tab lifecycle, dual-phase commands, modal scopes, lifecycle disposables and the working-copy flush barrier |
| [0091](0091-electron-migration.md) | Electron + napi-rs core, addon outside ASAR, bounded event queue, isolated Rayon pool |
| [0092](0092-agent-tool-layer.md) | Dev-only descriptor tool registry over CDP; tools delegate to domain objects |
| [0115](0115-glyph-registry.md) | One in-repo glyph registry, semantic names in command metadata, no vendor icon imports |
| [0119](0119-single-source-core-seam.md) | Rust `export_bindings` owns `CoreEndpoints` (`snake_case`, `deny_unknown_fields`); no `host_compat` or split core/host commands |
| [0129](0129-vault-entry-capabilities.md) | Single vault format capability table, `Vault` candidate/composite-revision seam, and plugin extension sync |
| [0130](0130-desktop-runtime-migration-electron-napi.md) | Desktop runtime migration from Tauri CEF/WebKitGTK to Electron + Node-API (napi-rs) |
