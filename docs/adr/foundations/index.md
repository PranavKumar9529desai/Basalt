# Foundations ADRs

| ADR | Decision |
| --- | --- |
| [0005](0005-frontend-fundamentals.md) | Single state-driven route, no Zustand (one Signal primitive), TS owns UI / Rust owns compute — amended by [0149](0149-imperative-host-vault-runtime-app-api.md)/[0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md) |
| [0011](0011-workbench-registry.md) | Shell renders from one viewRegistry; features and plugins contribute via registration — amended by [0149](0149-imperative-host-vault-runtime-app-api.md)/[0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md) (native `BasaltView` descriptors) |
| [0030](0030-settings-system.md) | Registry + declarative settings as a native `BasaltView` workspace tab, unified card layout, three persistence tiers — amended by [0152](../cache-storage/0152-workspacedb-persistence-authority.md) (Rust settings schema, host overlay) |
| [0041](0041-clipboard-service.md) | One shared clipboard service, MIME-dispatched paste, one undo step, main-process reads — amended by [0149](0149-imperative-host-vault-runtime-app-api.md) (host-owned) |
| [0044](0044-leaf-kind-resolution.md) | One Rust classifier, index-time `leaf_kind`, frontend consumes indexed truth |
| [0090](0090-workspace-lifecycle.md) | Imperative workspace lifecycle, dual-phase commands, modal scopes, lifecycle disposables and the working-copy flush barrier — amended by [0149](0149-imperative-host-vault-runtime-app-api.md)/[0152](../cache-storage/0152-workspacedb-persistence-authority.md) (v5, sole DocumentAuthority) |
| [0091](0091-electron-migration.md) | Electron + napi-rs core, addon outside ASAR, bounded event queue, isolated Rayon pool |
| [0092](0092-agent-tool-layer.md) | Dev-only descriptor tool registry over CDP; tools delegate to domain objects — amended by [0149](0149-imperative-host-vault-runtime-app-api.md)/[0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md) (HostDevBridge, core agent) |
| [0115](0115-glyph-registry.md) | One in-repo glyph registry, semantic names in command metadata, no vendor icon imports |
| [0119](0119-single-source-core-seam.md) | Rust `export_bindings` owns `CoreEndpoints` (`snake_case`, `deny_unknown_fields`); no `host_compat` or split core/host commands — amended by [0153](../vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md) |
| [0129](0129-vault-entry-capabilities.md) | Single vault format capability table, `Vault` candidate/composite-revision seam, and plugin extension sync |
| [0130](0130-desktop-runtime-migration-electron-napi.md) | Desktop runtime migration from Tauri CEF/WebKitGTK to Electron + Node-API (napi-rs) — amended by [0153](../vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md) (v5 direct port) |
| [0149](0149-imperative-host-vault-runtime-app-api.md) | App-lifetime `BasaltHost`, vault-lifetime `VaultRuntime`/`AppHub`, pure `@workspace/app-api`; removes React router/boot and legacy service locators |
| [0150](0150-feature-runtime-and-package-purity.md) | Two-entrypoint feature contract (`runtime.ts`/`index.ts`), pure leaf package entries, `@workspace/icons`, eager-chunk React and package-graph gates |
