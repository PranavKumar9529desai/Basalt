# ADR-030: Settings System Architecture — Unified Registry, Declarative Schema, and Obsidian-Class UX

**Decision (TL;DR):** Registry-driven settings modal with declarative per-section specs

## Status

Accepted (2026-09-08)

## Extends

- [ADR-001](../ui-layout/001-sat-css-theme-tokens.md) (`--sat-*` CSS Custom Properties for All Colors)
- [ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md) (shadcn/Radix Over Raw Tailwind Markup)
- [ADR-003](003-state-driven-navigation.md) (State-Driven Navigation Within the Workspace)
- [ADR-004](004-zustand-feature-state.md) (Zustand for Feature State Management)
- [ADR-011](011-registry-driven-workbench.md) (Registry-Driven Workbench)
- [ADR-029](../plugins/029-core-plugin-architecture.md) (Core Plugin Architecture)

---

## Context

Settings in an Obsidian-class desktop workspace are not an auxiliary dialog; they constitute the primary configuration engine, plugin lifecycle surface, and extensibility gateway of the entire workbench. Users configure editing ergonomics, hotkeys, theme and typography tokens, file management rules, and manage core and community plugins.

### 1. The Gap: Basalt Today vs. Obsidian Reference

A direct visual and architectural audit of Basalt's initial settings implementation against Obsidian (v1.13.7) reveals four foundational gaps:

#### A. Left Navigation Hierarchy and Polish

- **Obsidian Reference:**
  - Categorized into three distinct groups:
    1. **Options:** Core application preferences (`General`, `Appearance`, `Interface`, `Editor`, `Files and links`, `Hotkeys`, `Keychain`, `Core plugins`, `Community plugins`). Every item has a distinctive icon.
    2. **Core plugins:** Dynamically listed enabled core plugins that expose dedicated settings pages (`Backlinks`, `Canvas`, `Command palette`, `Daily notes`, `File recovery`, `Note composer`, `Page preview`, `Quick switcher`, `Sync`, `Templates`).
    3. **Community plugins:** Dynamically listed enabled community plugins (`Attachment Management`, `Calendar`, `Dataview`, etc.).
  - Search input at the top has a leading magnifying glass icon, keyboard focus shortcuts, and deep search capabilities.
- **Basalt Today:**
  - Text-only sidebar without icons.
  - Hardcoded navigation array in `store.ts`.
  - Static empty state placeholders (_"No core plugin settings yet"_, _"No community plugins installed"_) that did not reflect dynamically registered core plugins (like Templates and Daily Notes).
  - Search input was purely visual with no deep filtering across settings items.

#### B. Setting Item Layout and Visual Rhythm

- **Obsidian Reference:**
  - Uses an exact two-column horizontal layout per setting item (`.setting-item`):
    - **Left column (`setting-item-info`):** Setting name (medium font, high contrast) and setting description (muted color, relaxed line height, supporting inline markdown links for help docs).
    - **Right column (`setting-item-control`):** Action widget aligned to the right. Widgets include:
      - **Toggle switch:** For booleans (e.g., _Automatic updates_).
      - **Select / Dropdown:** For enumerated choices (e.g., _Language: English_).
      - **Button / Button Group:** For actions (e.g., _Check for updates_, _Log in / Sign up_, _Activate / Purchase_).
      - **Text / Number Input:** For strings/numbers (e.g., folder paths, date formats).
      - **Slider:** For ranges (e.g., font size, zoom).
      - **Color Picker:** For theme accent color.
      - **Hotkey Recorder:** For shortcut assignment.
  - Sub-section headings (`h3`, e.g., "Account", "Advanced") divide long pages into readable clusters.
  - Subtle divider line (`border-b border-[var(--sat-layout-border)]`) separates rows.
- **Basalt Today:**
  - `SettingsFields.tsx` stacked elements vertically: label on top, description in the middle, and full-width text input on the bottom.
  - Only supported string text inputs; zero support for switches, dropdowns, buttons, sliders, or sub-headings.

#### C. Extensibility & Core Plugin Integration

- In Obsidian, when a user enables a core plugin (e.g., Templates, Canvas, Backlinks) in the _Core plugins_ manager, that plugin's settings tab instantly appears under the "Core plugins" sidebar group. Disabling the plugin instantly removes the tab.
- In Basalt, plugins had no uniform registration hook to add settings tabs dynamically without editing core settings files.

#### D. Multi-Tier Persistence

- Settings lacked an explicit boundary between:
  - **Global / Machine settings:** UI theme, accent color, hardware acceleration, check for updates.
  - **Vault / Workspace settings:** Attachment paths, template folder, daily note format, enabled plugins.

---

## Decision

We adopt a **Registry-Driven, Declarative + Component Hybrid Settings Architecture** for Basalt. This brings complete visual, functional, and architectural parity with Obsidian, while remaining compliant with Basalt's four-layer architecture, `--sat-*` design tokens ([ADR-001](../ui-layout/001-sat-css-theme-tokens.md)), and shadcn/Radix component rules ([ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md)).

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            SettingsModal (Shell)                            │
│  ┌───────────────────────────┐  ┌────────────────────────────────────────┐  │
│  │        SettingsNav        │  │             SettingsPanel              │  │
│  │ ┌───────────────────────┐ │  │ ┌────────────────────────────────────┐ │  │
│  │ │ 🔍 Search settings...  │ │  │ │ Header: Title + Description       │ │  │
│  │ └───────────────────────┘ │  │ ├────────────────────────────────────┤ │  │
│  │                           │  │ │ SettingHeading ("Account")         │ │  │
│  │ OPTIONS                   │  │ ├────────────────────────────────────┤ │  │
│  │  ⚙️ General               │  │ │ SettingItem                        │ │  │
│  │  🎨 Appearance            │  │ │  - Name & Description (Left)       │ │  │
│  │  🖥️ Interface             │  │ │  - Switch / Dropdown / Btn (Right) │ │  │
│  │  📝 Editor                │  │ ├────────────────────────────────────┤ │  │
│  │  📁 Files and links       │  │ │ SettingItem                        │ │  │
│  │  ⌘  Hotkeys               │  │ │  - Name & Description (Left)       │ │  │
│  │  🧩 Core plugins          │  │ │  - Text Input / Slider (Right)     │ │  │
│  │  👥 Community plugins     │  │ ├────────────────────────────────────┤ │  │
│  │                           │  │ │ SettingHeading ("Advanced")        │ │  │
│  │ CORE PLUGINS              │  │ ├────────────────────────────────────┤ │  │
│  │  🔗 Backlinks             │  │ │ SettingItem ...                    │ │  │
│  │  🔲 Canvas                │  │ └────────────────────────────────────┘ │  │
│  │  📅 Daily notes           │  │                                        │  │
│  │  📋 Templates             │  │                                        │  │
│  └───────────────────────────┘  └────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### 1. Settings Tab Registry (`settingsRegistry`)

To eliminate hardcoded section arrays and satisfy [ADR-011](011-registry-driven-workbench.md) and [ADR-029](../plugins/029-core-plugin-architecture.md), settings tabs register dynamically. Each section declares an `id`, `label`, `group` (options / core-plugins / community-plugins), `icon`, `order`, optional `pluginId`, `isEnabled` predicate, optional `component` for complex sections, and optional `specs: SettingItemSpec[]` for declarative rendering.

#### Lifecycle Behavior:

- **Core Plugins:** When a plugin is loaded/enabled in the workbench, it calls `settingsRegistry.register(...)`.
- **Plugin Toggle:** When a plugin is disabled via the _Core plugins_ or _Community plugins_ manager, it unregisters its section via `settingsRegistry.unregister(id)`. If the user currently had that section open, `activeSection` automatically falls back to `"general"`.

---

### 2. Declarative Schema System (`SettingItemSpec`)

80% of settings screens are structured lists of standard controls. To prevent boilerplate across plugins and maintain strict visual uniformity, sections can declare their fields using `SettingItemSpec`. Supported control types: `toggle`, `text`, `number`, `dropdown`, `slider`, `button`, `button-group`, `color`. Each spec declares a `key` (store binding), `name`, optional `description` (ReactNode), optional `heading` divider, control-specific options (dropdown items, slider min/max/step, button specs), `keywords` for search, and optional `disabled` / `onChange` handlers.

---

### 3. Visual Primitives & Obsidian Layout Parity

All UI elements are built from modular, stateless primitives styled via `--sat-*` tokens, satisfying [ADR-002](../ui-layout/002-shadcn-radix-over-raw-html.md) and [ADR-001](../ui-layout/001-sat-css-theme-tokens.md):

- **SettingItem:** Two-column horizontal row — left: name + description; right: control widget. Separated by `--sat-layout-border`.
- **SettingHeading:** Sub-section divider with `h3` title and optional description.
- **Control widgets:** Switch/Toggle, Select/Dropdown, Button/Button Group, Text/Number Input, Slider, Color Picker — all sourced from `@workspace/ui`.

---

### 4. Navigation & Sidebar Architecture

The sidebar groups sections into three categories (Options, Core plugins, Community plugins) with a leading search input for real-time deep filtering. Sections with matching items display count badges; non-matching sections are hidden during search. Active section is highlighted with accent tint.

---

### 5. Search & Deep-Filter Subsystem

Users must be able to find any setting instantly without knowing which tab contains it. A memoized flat index maps every setting item (from both declarative `specs` and registered sections) into searchable records keyed by section ID, section label, item name, description, and keywords. Sidebar and panel both respond to the query in real time.

---

### 6. Multi-Tier Persistence Model

Settings are partitioned into three clean tiers of persistence:

| Tier               | Scope                | Storage Backend                        | IPC Methods                               | Canonical Examples                                                           |
| ------------------ | -------------------- | -------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| **Tier 1: Global** | App-wide (Machine)   | `config.json` in OS app-data           | `get_settings`, `set_setting`             | UI theme, accent color, font size, update check, hardware acceleration       |
| **Tier 2: Vault**  | Per-vault workspace  | `WorkspaceDb::vault_settings` table ¹  | `get_vault_settings`, `set_vault_setting` | Template folder, daily notes format, attachment folder, enabled core plugins |
| **Tier 3: Plugin** | Plugin private state | `.basalt/plugins/<id>/data.json`       | Plugin storage APIs                       | Plugin-specific cache, custom query presets                                  |

¹ **Amended 2026-10-22 (ADR-083).** This table originally named
`.basalt/settings.json`. ADR-056 subsequently moved per-vault state into
`WorkspaceDb` (`redb`) for crash safety and atomic writes, so a JSON sidecar
would be a second durability model for the same vault. Tier 2 is now a
`vault_settings` table (`WorkspaceDb` schema v2); the tier partition, ownership,
and IPC names are unchanged. Tier 1 examples above are authoritative: appearance
(theme, accent, font size) is app-level, so the pre-paint `theme_from_disk()`
read stays a plain `config.json` read.


#### Reactivity Contract

- Changes update the frontend Zustand store **optimistically** (0ms latency).
- Updates are written to the Rust backend asynchronously in the background.
- UI components subscribe to specific setting keys via `useSetting(key)`.

---

## Non-goals

1. **Native OS Multi-Window Popout (v1):** Settings renders as an in-app modal overlay inside the primary Electron window, not as a separate OS-level window.
2. **Cloud Sync Backend (v1):** The Account and License sections match Obsidian's UI layout as design placeholders; backend auth/sync infrastructure is deferred to dedicated cloud milestones.
3. **Arbitrary CSS Injection Sandbox:** Custom CSS snippet loading will follow a dedicated security ADR before allowing arbitrary CSS execution.

---

## Consequences

- **Total Obsidian Visual & Functional Parity:** Basalt gets the exact two-column, clean rhythm, categorized sidebar, and rich widget support seen in Obsidian 1.13.7.
- **Zero-Boilerplate Plugin Settings:** New core and community plugins define `specs: SettingItemSpec[]` and receive fully-styled, accessible, searchable settings tabs with zero React UI code.
- **Fast, Unified Search:** Settings can be searched globally across tabs and individual fields without lag.
- **Strict Architecture Compliance:** Conforms to four-layer downward dependency rules, ADR-001 tokens, ADR-002 primitives, and ADR-011 registry patterns.
