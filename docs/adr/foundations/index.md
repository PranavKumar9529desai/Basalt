# Foundations ADRs

| ADR | Decision |
|---|---|
| [003](003-state-driven-navigation.md) |  |
| [004](004-zustand-feature-state.md) |  |
| [005](005-typescript-rust-responsibilities.md) |  |
| [011](011-registry-driven-workbench.md) |  |
| [018](018-tab-lifecycle-and-persistence.md) |  |
| [030](030-settings-system-architecture.md) |  |
| [041](041-clipboard-service-architecture.md) |  |
| [044](044-leaf-kind-resolution.md) |  |
| [053](053-tauri3-alpha-cef-migration.md) |  |
| [055](055-single-instance-focus-relay.md) |  |
| [088](088-push-targeted-dataflow-and-transactional-workspace-store.md) | Push-targeted dataflow: elimination of AppContext, single unified transactional workspace store (transact), micro-selectors, and eventual Redb persistence |
| [089](089-hierarchical-scopes-and-dual-phase-commands.md) | Hierarchical scopes & dual-phase commands: modal scope isolation, layout-aware key matching, and centralized command registry |
| [090](090-lifecycle-primitives-and-working-copy-registry.md) | Lifecycle primitives & working copy registry: @workspace/utils extraction, DisposableStore unlisten management, Emitter exception isolation, and universal flush barrier |
| [091](091-desktop-runtime-migration-electron-napi.md) | Desktop runtime migration: Tauri CEF/WebKitGTK → Electron + Node-API (`napi-rs`). **Partially implemented** — conformance checklist in §8 |
