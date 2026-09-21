---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T8 — Frontend plugin module

## Question

Build `apps/tauri/src/features/plugins/` — the frontend feature module for WASM plugins. This is the React/TypeScript side that talks to the three existing Tauri IPC commands.

**What exists today:**

- 3 Tauri commands in `commands/plugins.rs`: `list_plugins`, `set_plugin_enabled`, `run_plugin_command`
- `CommunityPluginsSection.tsx` — dead stub in settings
- No IPC wrappers, no store, no hooks on the TS side

**What to build:**

1. **IPC layer** (`lib/api.ts` or similar) — typed wrappers around `invoke("list_plugins")`, `invoke("set_plugin_enabled", { id, enabled })`, `invoke("run_plugin_command", { command_id })`. Types come from Rust serde → camelCase: `PluginInfo { id, name, version, capabilities, status, dir, commands }`, `PluginStatus` tagged union.

2. **Zustand store** (`store.ts`) — holds `PluginInfo[]`, exposes `loadPlugins()`, `togglePlugin(id)`, `runCommand(commandId)`. Subscribes to the list for reactive rendering. Following the existing pattern (e.g. `features/search/store.ts`, `features/settings/settings-data.ts`).

3. **Hooks** — `usePlugins()` (returns store state + actions), `usePluginCommands()` (returns flat list of plugin commands for the command palette).

4. **Barrel** (`index.ts`) — exports store, hooks, types. Following CONVENTIONS: named exports only, no `export default`.

**Where it fits in the architecture:**

- `features/plugins/` — business logic, state, IPC. No UI components here (UI goes in `app-shell/views/` or settings sections).
- Imports from: `@tauri-apps/api/core` (invoke), shared path utils.
- Exports to: `shared/` (if cross-feature wiring needed), settings sections, command palette.

**No decisions needed** — this is pure implementation. The IPC surface exists, the types exist, the pattern exists in other features.

## Resolution

**Resolved 2026-09-17 (task slice).** `apps/tauri/src/features/plugins/` created:

```
features/plugins/
├── index.ts              ← barrel, named exports only
├── types.ts              ← PluginInfo, PluginStatus, PluginCommand
├── lib/api.ts            ← typed invoke() wrappers
├── store.ts              ← Zustand store
└── hooks/
    ├── usePlugins.ts     ← state + actions
    └── usePluginCommands.ts  ← derived flat command list
```

- Store: `PluginInfo[]`, `loadPlugins()`, `togglePlugin(id, enabled)` (updates from single-round-trip refresh), `runCommand(commandId)`.
- Wire types derived from Rust serde: `PluginStatus { kind: "disabled"|"loaded" } | { kind: "failed", reason }` (snake tag); `PluginInfo { id, name, version, capabilities: string[], status, dir, commands: string[] }` (transparent PluginId serializes as plain string).
- `run_plugin_command` IPC arg is camelCase `{ commandId }` (Tauri renames snake_case Rust args).
- Verification: `bun run lint` clean, `apps/tauri` tsc clean.
- Not wired into settings UI (that's T12, separate session); no components created (logic-only feature per architecture).
