# Settings system

> **Amended by [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> Rust defines the single `SettingsSchema` (explicit scope + default per key);
> generated TypeScript replaces the hand-maintained TS/onboarding scope maps;
> `BasaltHost` owns settings as an app layer plus replaceable vault overlay;
> `set` is optimistic with rollback; scope migration is explicit and lossless.
> This resolves the double-source note below.

- Status: accepted
- Implementation correction (../../../ARCHITECTURE.md)):
  the live `SettingsClient` API is `get/getAll/set/applyAll/onChanged` plus
  per-key `signal()` (no `refresh()`/`replaceAll()`); boot/import use
  `applyAll`, and the manifest has `boot`/`set_setting` (no
  `get_settings`/`get_vault_settings`/`set_vault_setting` endpoints). The TS/UI
  seam is the framework-free `vanilla-primitive/` mounts over `@ui-sdk/core`
  in `packages/ui`; `@ui-sdk/react` and first-party React adapters are deleted
  (ADR-0136/0151). Scope is Rust-generated and single-source.

## §1 (Settings Tab Registry) — `settingsRegistry`
Settings tabs register dynamically; no hardcoded navigation arrays. Each section declares `id`, `label`, `group` (`options` / `core-plugins` / `community-plugins`), `icon`, `order`, optional `pluginId`, `isEnabled` predicate, optional `component` for complex sections and optional `specs: SettingItemSpec[]` for declarative rendering. Loading/enabling a core plugin calls `settingsRegistry.register(...)`; disabling it calls `unregister(id)`, and if that section was open, `activeSection` falls back to `general`. Section families: Appearance (accent color, font family, base font size, §1.B), Editor (§1.C), Files & links (§1.D), Daily notes, Templates, Tasks, Hotkeys, Core plugins, Community plugins.

## §2 Declarative Schema System (`SettingItemSpec`)
Standard controls are declared, not hand-written: `toggle`, `text`, `number`, `dropdown`, `slider`, `button`, `button-group`, `color`. A spec declares `key` (store binding), `name`, optional ReactNode `description`, optional `heading` divider, control options (dropdown items, slider min/max/step, button specs), `keywords` for search, and optional `disabled`/`onChange`. Simple spec groups render as one rounded card of `setting-items`; complex sections (hotkeys, plugin manager) use registered components.

## §3 (Container, Visual Primitives & Card Grammar)
Settings is hosted as a **native `BasaltView` workspace tab/pane** (`type: "settings"`, static title `"Settings"` with gear icon), replacing the legacy `SettingsModal` overlay:
- **Singleton focus-or-open:** `Cmd/Ctrl+,` and the ribbon gear focus an existing Settings leaf if one is already open, or open a new Settings tab in the active main tab group. Settings is vault-workspace-only (not shown on the no-vault splash screen).
- **View-state persistence:** `activeSection` persists in the leaf's view state via `ViewStateRegistry` and workspace snapshot v5.
- **Responsive split layout:** at `≥ 720px` container width, Settings renders a centered floating two-column layout (borderless left nav + content column); below `720px` (narrow split panes beside a note), the nav collapses into a compact top bar (section selector + search input).
- **Visual grammar (`basalt-design-engineer`):** `--sat-surface-1` canvas; one unified rounded card (`--sat-surface-2`, `1px` `--sat-layout-border-subtle` border, internal `1px` hairlines between rows) per heading group; two-column rows (name + description left, quiet right-aligned `@workspace/ui` vanilla controls on the right); **zero per-row scope badges**; no `← Back to app` button. All styling uses `--sat-*` tokens, OKLCH washes (`--sat-wash-hover`/`--sat-wash-active`), and `sat-type-*` roles, verified in both Dark and Light/Paper polarities.

## §4 (Navigation & Sidebar Architecture)
The floating sidebar groups real-settings-only sections into `Options` (`General`, `Appearance`, `Editor`, `Files and links`, `Hotkeys`, `Core plugins`, `Community plugins`), `Core plugins` (enabled built-in plugins with specs), and `Community plugins`, with a leading search input for real-time deep filtering. Matching sections show `tabular-nums` hit counts; non-matching sections hide during search; active items use a soft OKLCH wash pill. `Graphics acceleration` lives in `General` (alongside updates/language), with no duplicate plugin-toggle row in `General` and no empty placeholder pages.

## §5 Search & Deep-Filter Subsystem
A memoized flat index maps every setting item — from declarative `specs` and registered sections — to records keyed by section id, section label, item name, description and keywords. Sidebar and content panel both respond to the query in real time; non-matching items are filtered out, matched substrings are marked, and when the active section has zero hits, search automatically selects the first matching section while keeping focus in the search input.

## §6 Multi-Tier Persistence Model
Three clean tiers:
- **Tier 1 — Global (app/machine):** `config.json` in OS app-data; `get_settings`/`set_setting`. Theme, accent, font size, update check, hardware acceleration. Appearance is app-level, so pre-paint `theme_from_disk()` remains a plain `config.json` read.
- **Tier 2 — Vault:** `WorkspaceDb::vault_settings` table (redb, schema v2); `get_vault_settings`/`set_vault_setting`. Template folder, daily note format, attachment folder, enabled core plugins. A `.basalt/settings.json` sidecar is rejected — it would be a second durability model for the same vault.
- **Tier 3 — Plugin:** `.basalt/plugins/<id>/data.json`, plugin storage APIs. Plugin caches and custom query presets.

`DEFAULTS ⊕ app ⊕ vault` — the vault tier wins per key; only default-only keys are deleted on revert. Reactivity: `SettingsClient` updates its per-key signals and emits `settings:changed` optimistically (0 ms), writes flush to Rust in the background, and UI surfaces subscribe to `settings.onChanged`/`settings.signal(key)` with no Zustand store.

**Authority (current):** `App.settings` (`SettingsClient`, ADR-0139 §2.6, ADR-0149 §3) is the sole frontend owner of the merged map, seeded from the boot payload (`DEFAULTS ⊕ app ⊕ vault`) when the hub is constructed. `set(key, value)` lands the value locally, updates per-key signals and emits `settings:changed` synchronously (0 ms), then persists through `set_setting`; a rejected persist restores the prior value, emits the rollback, and rethrows. `applyAll` applies boot/import payloads; there is no standalone settings query. UI surfaces subscribe through `settings.onChanged`/`settings.signal(key)` or `app.events`, and runtime reads (e.g. vault tree `fileSortOrder`) read `app.settings` directly. There is no Zustand store or React hook projection. Session ownership and vault-overlay replacement live in ADR-0152.

**Non-goals:** no native OS multi-window settings popout in this pass (hosted as a native `BasaltView` workspace tab instead of a modal overlay or separate `BrowserWindow`); no cloud sync backend (no placeholder Account/Sync/Keychain pages); no arbitrary CSS injection sandbox until a dedicated security ADR. Plugins get styled, searchable, accessible settings from `specs` with zero React UI code; all commands remain configurable even outside their active context.
