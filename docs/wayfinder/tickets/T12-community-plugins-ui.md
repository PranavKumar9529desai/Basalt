---
status: closed
assignee:
blocked_by: T8
created: 2026-09-17
closed: 2026-09-17
map: ../plugin-system-map.md
---

# T12 — CommunityPluginsSection

## Question

Replace the dead stub in `CommunityPluginsSection.tsx` with a real plugin management UI that renders the `PluginInfo[]` from the host.

**What exists:**

- `apps/tauri/src/features/settings/components/sections/CommunityPluginsSection.tsx` — single placeholder row.
- `CorePluginsSection.tsx` — working pattern: renders a roster with icon + name + description + toggle + gear button. Each row uses the settings registry.
- Settings nav already has `"community-plugins"` group wired.

**What to build:**

- Render each WASM plugin from `usePlugins()` (from T8's store) as a row with:
  - Name, version, status badge (Loaded/Failed/Disabled)
  - Enable/disable toggle (calls `set_plugin_enabled`)
  - Capabilities list (collapsed, expandable)
  - Error reason if status is Failed
- Empty state: "No community plugins installed. Place plugin directories in `.basalt/plugins/`."
- Follow the `CorePluginsSection` pattern — same row layout, same toggle mechanism.

**No decisions needed** — pure implementation, follows existing patterns.

## Resolution

Resolved (2026-09-17).

1. `CommunityPluginsSection.tsx`: Replaced stub with full plugin management roster:
   - Status badge (`Loaded` / `Failed` / `Disabled`) using shadcn `Badge`.
   - Error callout for failed plugins.
   - Capabilities rendered as shadcn `Badge` outline tags.
   - Master enable/disable toggle using `SettingToggle` (`Switch`).
   - Reload button with spinning icon using shadcn `Button`.
2. Clean 3-layer architecture wiring:
   - `features/settings/lib/communityPluginContext.ts`: Defines `CommunityPluginContext` + `useCommunityPlugins` (types-only import from `features/plugins`).
   - `shared/CommunityPluginProvider.tsx`: Cross-feature orchestration bridging `usePlugins()` store into settings context.
   - `app-shell/Overlays.tsx`: Wraps `SettingsModal` in `CommunityPluginProvider`.
3. Verified clean with `bun run lint` and `tsc --noEmit`.
