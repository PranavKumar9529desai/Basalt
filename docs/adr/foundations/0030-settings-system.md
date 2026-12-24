# Settings system

> **Amended by [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> Rust defines the single `SettingsSchema` (explicit scope + default per key);
> generated TypeScript replaces the hand-maintained TS/onboarding scope maps;
> `BasaltHost` owns settings as an app layer plus replaceable vault overlay;
> `set` is optimistic with rollback; scope migration is explicit and lossless.
> This resolves the double-source note below.

- Status: accepted
- Implementation correction (../../../ARCHITECTURE.md)):
  the live `SettingsClient` API is `get/getAll/set/applyAll/onChanged` (no
  `refresh()`/`replaceAll()`); boot/import use `applyAll`, and the manifest has
  `boot`/`set_setting` (no `get_settings`/`get_vault_settings`/`set_vault_setting`
  endpoints). The TS/UI adapter seam is `@ui-sdk/react` behind `packages/ui`
  adapters, not Radix directly. **Known double-source to resolve:** TS
  `settingScope()` (vault list, default app), Rust `SettingScope::of_key` (12-key
  app list, default vault), and onboarding's scope map disagree for several keys;
  see `ARCHITECTURE.md` §9 before relying on a tier.

## §1 (Settings Tab Registry) — `settingsRegistry`
Settings tabs register dynamically; no hardcoded navigation arrays. Each section declares `id`, `label`, `group` (`options` / `core-plugins` / `community-plugins`), `icon`, `order`, optional `pluginId`, `isEnabled` predicate, optional `component` for complex sections and optional `specs: SettingItemSpec[]` for declarative rendering. Loading/enabling a core plugin calls `settingsRegistry.register(...)`; disabling it calls `unregister(id)`, and if that section was open, `activeSection` falls back to `general`. Section families: Appearance (accent color, font family, base font size, §1.B), Editor (§1.C), Files & links (§1.D), Daily notes, Templates, Tasks, Hotkeys, Core plugins, Community plugins.

## §2 Declarative Schema System (`SettingItemSpec`)
Standard controls are declared, not hand-written: `toggle`, `text`, `number`, `dropdown`, `slider`, `button`, `button-group`, `color`. A spec declares `key` (store binding), `name`, optional ReactNode `description`, optional `heading` divider, control options (dropdown items, slider min/max/step, button specs), `keywords` for search, and optional `disabled`/`onChange`. Simple spec groups render as one rounded card of `setting-items`; complex sections (hotkeys, plugin manager) use registered components.

## §3 (Visual Primitives & Obsidian Layout Parity)
All UI is built from modular stateless primitives styled with `--sat-*` tokens and shadcn/Radix wrappers. `SettingItem` is a two-column row — left name + description, right control widget — separated by `--sat-layout-border`; `SettingHeading` is an `h3` sub-section divider with optional description; control widgets come from `@workspace/ui` (switch, select, button/button group, text/number input, slider, color picker). No raw markup or ad-hoc colors.

## §4 (Navigation & Sidebar Architecture)
The sidebar groups sections into Options, Core plugins and Community plugins, with a leading search input for real-time deep filtering. Matching items produce count badges; non-matching sections are hidden during search; the active section is accented.

## §5 Search & Deep-Filter Subsystem
A memoized flat index maps every setting item — from declarative `specs` and registered sections — to records keyed by section id, section label, item name, description and keywords. Sidebar and content panel both respond to the query in real time; non-matching items are filtered out and matched substrings are marked in the response.

## §6 Multi-Tier Persistence Model
Three clean tiers:
- **Tier 1 — Global (app/machine):** `config.json` in OS app-data; `get_settings`/`set_setting`. Theme, accent, font size, update check, hardware acceleration. Appearance is app-level, so pre-paint `theme_from_disk()` remains a plain `config.json` read.
- **Tier 2 — Vault:** `WorkspaceDb::vault_settings` table (redb, schema v2); `get_vault_settings`/`set_vault_setting`. Template folder, daily note format, attachment folder, enabled core plugins. A `.basalt/settings.json` sidecar is rejected — it would be a second durability model for the same vault.
- **Tier 3 — Plugin:** `.basalt/plugins/<id>/data.json`, plugin storage APIs. Plugin caches and custom query presets.

`DEFAULTS ⊕ app ⊕ vault` — the vault tier wins per key; only default-only keys are deleted on revert. Reactivity: frontend Zustand store updates optimistically (0 ms), writes flush to Rust in the background, and components subscribe via `useSetting(key)`.

**Authority (current):** `App.settings` (`SettingsClient`, ADR-0139 §2.6) is the sole frontend owner of the merged map, seeded from the boot payload (`DEFAULTS ⊕ app ⊕ vault`) when the hub is constructed. `set(key, value)` lands the value locally and emits `settings:changed` synchronously (0 ms for React readers), then persists through `set_setting`; a rejected persist restores the prior value, emits the rollback, and rethrows. `refresh()` returns the local merged values — the generated contract carries no standalone settings query, so refresh issues no `boot` RPC; a boot or import payload applies through `replaceAll`. `AppRuntime` binds the client to the Zustand settings store (`bindSettingsClient(app.settings)`) at runtime creation and unbinds on dispose, leaving `useSettingsStore` / `useSetting(key)` as a passive projection for React subscribers. Non-React runtime reads (e.g. the vault tree `fileSortOrder`) read `app.settings` directly. Session ownership and lifecycle (binding lifetime, seed/replace points) live in ADR-0139 §2.6.

**Non-goals:** no native OS multi-window settings popout in v1 (in-app modal overlay only); no cloud sync backend (Account/License are UI placeholders); no arbitrary CSS injection sandbox until a dedicated security ADR. Plugins get styled, searchable, accessible settings from `specs` with zero React UI code; all commands remain configurable even outside their active context.
