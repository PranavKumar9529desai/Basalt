# UI primitives — agent-visibility baseline (pre-migration oracle)

Status: recorded before the UI SDK migration, at integration base
`f9473eebde33212e8a36f24da8e4987e23b204d7` (2026-12-10). This file is the
oracle later migration tickets diff against: after a surface migrates, an
agent should be able to see and operate at least what this table says it can
today, and every control listed as unnamed below is expected to gain an
accessible name or an explicit decision.

Method: code reading, not live probing. Agent visibility means the catalog in
`apps/desktop/src/renderer/shared/agent/catalog.ts` (44 tools; tools read
stores and commands, never raw DOM). Accessible name means, in order of
precedence used below: `aria-label`, `aria-labelledby` pointing at a real
`id`, an associated `<label>`, text content, or `sr-only` text. A
`placeholder` does not count as a name. File paths are repo-relative.

## What an agent can see and operate today, per surface

| Surface | Visible through the catalog | Operable through the catalog |
| --- | --- | --- |
| Settings controls | `ui_state.settings` reports only `{open, section, searchQuery}`. `layout_audit` on `settings` reports geometry and counts, with issue descriptors of `{tag, role, id, textSample}` — no values, no checked/expanded state, no accessible names. | Opening settings via `command_execute` (`app:open-settings`). No tool reads or writes any setting value, and no tool activates a settings control by name. |
| Dialogs | `ui_state` reports a count (`openDialogCount`, from `[role="dialog"]` elements) plus boolean flags for the dialogs its author wired up (settings, search, quick switcher, command palette, export, template picker, task modal, theme picker, lightbox, file recovery). `ui_state.activeElement` reports `{tag, role, ariaLabel, ariaControls}` for the focused element only. | The dialogs with dedicated tools: `quick_switcher`, `search_modal`, `command_palette` (open/close). Others only where a registered command opens them (`command_execute`). |
| Menus | `context_menu_open` opens the editor context menu and returns `{path, selection, handled, point}` — not the menu items. `ui_state.contextMenuOpen` is a presence boolean (`[role="menu"]` exists). | Only the editor context menu, and only opening it. Dropdown menus have no open tool and no `layout_audit` surface. |
| Popovers | Nothing. No tool opens a popover or reports popover content or state. | Nothing. Popover-based controls (font picker, spellcheck languages) are reachable only visually (screenshot/witness). |
| Pickers | The palette family: `ui_state.quickSwitcher` / `searchModal` report `{open, query, results, loading}`; `palette_search` finds commands by name with availability. File, filterable, and searchable pickers report nothing directly; the canvas file pickers are observable after the fact via `canvas_state` (see `file-picker-smoke.ts`). | `quick_switcher` and `search_modal` take `{open, query}`; `command_execute` runs a command by id from `palette_search`. |
| Ribbon / dock / tab-strip / file-tree triggers | `ui_state.docks` reports `{open, width, activeView}` per side dock. `list_tabs` reports tab paths, view types, and flags. `workspace_chrome` reports measured region geometry and tab alignment. `layout_audit` covers `tab-bar`, `sidebar-left`, `sidebar-right`, and `workspace` — geometry and row counts only. | Tabs by path (`tab_activate`, `tab_close`), notes by path (`note_open`). No tool clicks a ribbon item, dock tab, or file-tree node by its label. |
| Calendar | Nothing specific. The calendar surfaces are `CalendarView`/`EventCalendarView` (features/calendar) and `ComposerCalendar` (features/editor); no catalog tool reads or drives them. | Nothing. |
| Form controls (generic) | `layout_audit`'s interactive selector finds buttons, inputs, and ARIA widgets to measure them; its descriptors carry no `aria-label`, value, or checked state. The `editor_*` tools cover the editor, not form controls. | Nothing by label or id. The only named-control operations in the catalog are the per-surface tools above. |

Two couplings worth knowing before migrating: `layout_audit` locates the
settings dialog through the search input's placeholder text
(`input[placeholder="Search settings..."]`, `tools/layoutAudit.ts`), and the
quick-switcher / command-palette / search audits locate their dialogs through
`input[aria-controls=...]`. Renaming those hooks breaks the audits silently
(they return `mounted: false`).

## Controls lacking an accessible name (verified in code)

Settings controls are the large group. The root cause is structural:
`SettingItem` (`features/settings/components/layout/SettingItem.tsx`) renders
the setting's name as a plain `<span>` with no `id`, and the control column
has no `aria-labelledby`; none of the four main controls below accepts a
label prop, so a call site has no way to name them short of editing the
control component. `SettingsFields` (`layout/SettingsFields.tsx`) passes only
value/handlers to all of them.

1. **SettingToggle** — `Switch.Root` gets `checked`, `onCheckedChange`,
   `disabled`, `className` only: no `aria-label`, no `id`
   (`features/settings/components/controls/SettingToggle.tsx:24-31`). Every
   toggle-type setting rendered through `SettingsFields`, plus the plugin
   toggles in `CorePluginsSection.tsx` and `CommunityPluginsSection.tsx`,
   is unnamed. Contrast: the snippet toggle in
   `sections/AppearanceSection.tsx:86-94` passes
   `aria-label={Toggle snippet …}` directly to `Switch.Root` and is named —
   the primitive wrapper accepts the prop; the settings wrapper drops it.
2. **SettingDropdown** — `Select.Trigger` has no `aria-label` and no `id`;
   its accessible name comes from `Select.Value`'s text content, i.e. the
   currently selected option's label, not the setting's name
   (`controls/SettingDropdown.tsx:35-40`). The name is present but wrong:
   an agent (or screen reader) hears the value, not the question.
3. **SettingSlider** — `Slider.Root` and `Slider.Thumb` get no `aria-label`
   and no `id`; the numeric readout is an unassociated `<span>`
   (`controls/SettingSlider.tsx:38-57`). The thumb (the focusable slider)
   is unnamed.
4. **SettingInput** — the `Input` gets no `aria-label` and no `id`; naming
   relies on `placeholder`, which is not an accessible name
   (`controls/SettingInput.tsx:60-84`). Covers both `text` and `number`
   settings via `SettingsFields`.
5. **SettingsSearch input** — placeholder-only naming
   (`layout/SettingsSearch.tsx:30-46`). Its clear button is the exception in
   the same file: `aria-label="Clear settings search"` (line 56).
6. **SettingSpellcheckLanguages** — the filter `Input` is placeholder-only
   (line 89-95), and the trigger `Button` has no `aria-label`; its name is
   the selected-languages summary text (lines 77-87), the same
   value-as-name pattern as SettingDropdown. Each language `Checkbox.Root`
   has no `aria-label` either; the language name is a sibling `<span>`
   inside a wrapping `<label>` (lines 100-112), so the naming depends on
   wrapper semantics rather than an explicit association.
7. **ToolbarIconButton in `render` mode** — when a caller supplies `render`,
   the required `label` prop becomes tooltip text only and is not copied
   onto the supplied element (`packages/ui/src/components/toolbar-icon-button.tsx:44-64`).
   Such instances are unnamed unless the caller sets `aria-label` on the
   rendered element itself. `SettingColor` does (see below); the mechanism
   itself does not guarantee it.
8. **Form primitives under `packages/ui/src/components/ui/` as a class** —
   `Switch`, `Slider`, `Checkbox`, `Input`, `Select`, and `Textarea` are
   pass-through wrappers: they forward props (including `aria-label` when a
   caller passes one) and set no naming default of their own. Unnamed
   instances therefore arise at call sites that omit the prop — items 1–4
   are the settings instances of this pattern. `SearchInput` is the
   partial exception: its clear button is named via the required
   `clearLabel`, while the text input itself still depends on the caller
   passing `aria-label` through props.

Minor: `SettingColor`'s swatch group container is a plain `<div>` with no
group role or label (`controls/SettingColor.tsx:30-36`); the swatches
themselves are named (below), so only the group is anonymous.

## Controls verified named (contrast set)

These were read in code and carry names today; migration should not regress
them:

- **SettingColor swatches** — `aria-label="Accent color: {label}"` plus
  `aria-pressed` (`controls/SettingColor.tsx:48-49`).
- **SettingFontPicker** — trigger `aria-label={label}` where `SettingsFields`
  passes the setting name (`layout/SettingsFields.tsx:165`); search input
  `aria-label="Search installed fonts"`; choices `fieldset`
  `aria-label="{label} choices"` (`controls/SettingFontPicker.tsx:102,113,124`).
- **Settings chrome** — dialog `aria-label="Settings"`, close button
  `aria-label="Close settings"` (`SettingsModal.tsx:61,71`); nav section
  buttons carry their section label as text (`SettingsNav.tsx:91-114`);
  snippet refresh/reset/unbind buttons carry explicit labels
  (`AppearanceSection.tsx:48`, `HotkeysSection.tsx:227,251`).
- **Dialogs generally** — `DialogContent`'s default close button contains
  `sr-only` text "Close" (`packages/ui/src/components/ui/dialog.tsx:73-74`),
  and `DialogFrame`/`ConfirmDialog` route titles through
  `DialogPrimitive.Title` (`dialog-frame.tsx:28-30`). A dialog that bypasses
  `DialogTitle`/`DialogFrame` and passes no `aria-label` to `DialogContent`
  has no name from the wrapper; `SettingsModal` passes `aria-label`
  explicitly.
- **Calendar** — the wrapper (`packages/ui/src/components/ui/calendar.tsx`)
  sets no labels itself; day and nav buttons are named by react-day-picker's
  own defaults (locale labels for previous/next month and for day buttons,
  verified in the installed `react-day-picker` dist). The wrapper's chevron
  replacement is decorative icon content inside those labelled buttons.
- **Chrome triggers** — ribbon items (`aria-label={label}`,
  `ribbon/RibbonItem.tsx:34`; `label` is required), dock-group strip tabs
  (`aria-label={item.label}`, `dock/DockGroupStrip.tsx:94`) and its
  "More dock tabs" overflow button (line 293), tab close/unpin
  (`tabs/Tab.tsx:98,133`), tab overflow "Show all tabs"
  (`tabs/TabOverflowMenu.tsx:50`), tab strip landmark `aria-label="Open tabs"`
  (`tabs/TabStrip.tsx:178`), file-tree expand/collapse labels
  (`file-tree/FileTreeNode.tsx:205`), and window controls
  (`window-controls/WindowControls.tsx:42,57,100`) all carry names in code.
  None of that makes them agent-operable: naming is not visibility, per the
  table above.

## Re-verification

- Tool inventory: `bun run agent:list` (44 tools at baseline).
- Smoke gate over this surface: `scripts/agent/scenarios/ui-primitives-smoke.ts`
  (registry reachable, `app_state`/`ui_state` respond, quick switcher opens
  and is reported by `ui_state`).
- Named/unnamed claims: re-read the cited files; each entry above names the
  exact element and attribute (or its absence).

## #393 chunk re-cut and per-row tooltip audit (2026-12-10)

Before/after sizes are from two production renderer builds in this worktree
(`bun run build:renderer` at HEAD vs with the #393 chunk rules); module
counts are from the sourcemap audit build. The old single `ui-vendor`
bucket (98,990 B) mixed excalidraw-only `@radix-ui`/`@floating-ui` modules
with entry-graph `dompurify`; the automatic `popup-` (71,448 B) and
`use-primitive-` (39,944 B) vendor chunks had no name or gate.

| Band | Before | After | Gate |
| --- | --- | --- | --- |
| `ui-vendor` (deleted) | 98,990 B | — | — |
| `ui-core` (shell basics + shared popup/use-primitive engines) | `popup-` 71,448 + `use-primitive-` 39,944 + button/tooltip/checkbox/input/switch/separator vendor ≈30,840 automatic | 141,126 B | ≤160,000 B |
| `ui-menu` (menu vendor; shell mounts it via app-shell `VaultProfile`/`FileExplorerToolbar`) | automatic with dropdown adapters | 36,422 B | ≤45,000 B |
| `ui-popup` (select/popover/dialog/calendar vendor, lazy only) | `select-` 51,462 + `dialog-` 13,426 + `calendar-` 30,963 automatic | 81,286 B | ≤95,000 B |
| `excalidraw-vendor` | 3,996,825 B | 4,069,636 B (+72,811 radix/floating) | ≤4,300,000 B |
| `app-shared` (gained `dompurify`) | 59,537 B | 86,365 B | via entry graph |
| entry `index-*.js` | 145,663 B | 145,657 B | ≤750,000 B (unchanged) |

Sourcemap audit of the pre-cut bundle: 73 `@radix-ui` modules and 5
`@floating-ui` modules, every one a transitive dep of excalidraw
(`@excalidraw/excalidraw` → `@radix-ui/react-popover`/`react-tabs` →
`react-popper` → `@floating-ui/react-dom`), so both now group in
`excalidraw-vendor` behind a comment naming that chain — `@floating-ui`
is live, not a dead alternative. `@base-ui/*` emitted zero modules (no
live importer; only it depended on the npm `tabbable`/`reselect`
packages), so those regex alternatives are removed, not carried over.
Post-cut, `ui-popup` is imported only by the lazy adapter chunks
(`calendar-`, `dialog-`, `popover-`, `popup-surface-`, `select-`): the
entry chunk and `index.html` carry no `ui-popup` reference, asserted in
`chunks.test.ts` alongside the per-band ceilings above and the retained
entry ceiling. Dev prebundle (`optimizeDeps.include`) lists exactly the
15 distinct `@ui-sdk/react/*` subpaths imported under
`packages/ui/src/components/ui/` (accordion, button, calendar, checkbox,
dialog, input, menu, popover, scroll-area, select, separator, slider,
switch, tabs, tooltip); no src module imports `@ui-sdk/core` directly.

### Per-row tooltip instances: keep-with-numbers, no shared-instance rewrite

Every audited surface is virtualized, so mounted tooltip count is bounded
by viewport rows + overscan on both sides, independent of vault or list
size — instance count is not the cost today:

| Surface | Virtualizer (overscan, row) | Tooltips per mounted row | Content | Decision |
| --- | --- | --- | --- | --- |
| File tree (`FileTreeNode.tsx`) | `FileTree.tsx:58`, overscan 8, 26px | 1 | full path (label truncated; trigger already `aria-label`s the path) | keep |
| Backlinks (`BacklinksRow.tsx`) | `BacklinksView.tsx:83`, overscan 12, 26px | note 1, mention 1, unlinked 2 (excerpt + link-action button) | full path; `name · line`; same + "Link mention" | keep |
| Outgoing links (`OutgoingLinksRow.tsx`) | `OutgoingLinksView.tsx:92`, overscan 12, 30px | link 1 (resolved/unresolved branches exclusive); match 0 on excerpt + 1 per candidate file button | resolved path or "Not created yet"; `file · Create link` | keep |
| Assets (`AssetRow.tsx`) | `AssetsBrowser.tsx:51`, overscan 12, 26px | 2 (file-type icon + ref-count/orphan badge; the two badges are mutually exclusive) | file type; "Referenced by N notes" / "Not referenced by any note" | keep |
| Tag notes (`TagNotesList.tsx`) | internal, overscan 10, 26px | 1 | full path | keep |

The installed ui-sdk docs (0.1.0-beta.24,
`docs/components/tooltip.md` §Shared) do support one shared tooltip via
`createTooltipController<Payload>()`, but only with restructured
composition: one list-level `TooltipContent` reading the payload from
controller state, `controller`/`payload` props on every trigger, and a
name on every trigger. That changes the caller interface at all five
sites, so it fails #393's "without caller interface change" condition
and was not done speculatively — the adapter seam stays per-row
`<Tooltip><TooltipTrigger/><TooltipContent/></Tooltip>`. Revisit only if
a surface loses virtualization or a profile shows tooltip mount cost.
No per-row shapes changed, so no frame probes were run for this audit;
typing surfaces were not touched by the chunk re-cut (entry chunk size
unchanged, table above).
