# UI SDK primitive seam

> **Amended by [ADR-0151](0151-vanilla-ui-signals-basalt-view.md):**
> `vanilla-primitive/` is the primary control layer over pinned `@ui-sdk/core`;
> one adapter module owns all private renderer imports (including dialogs);
> the agent bridge imports `@ui-sdk/core/agent`; first-party React adapters are
> deleted (Stage 4); `@ui-sdk/web` spike recorded in
> `docs/improvements/final-workspace-architecture/decisions/ui-sdk-web-spike.md`. Attribute merge,
> dialog cleanup, dynamic segmented items, and agent parity tests are required.

- Status: accepted
- Amends: ADR-0001 (primitive-import line), ADR-0092 (agent bridge tools)

Basalt's headless primitives are `@ui-sdk/react` / `@ui-sdk/core`, consumed only through adapter modules in `packages/ui/src/components/ui/` that bake in the `--sat-*` token contract. Callers import `@workspace/ui/components/ui/<name>` and never the vendor package. This replaces the previous Base UI + Radix stack, whose manifests, catalog entry, and direct imports are deleted.

**Why UI SDK.** The switch is behavior-first: ui-sdk ships framework-free behaviors (popup, selection, typeahead, focus, keyboard) in `@ui-sdk/core` with thin React parts, and its components are agent-addressable by construction — named controls with inspectable state and actions. That made the agent bridge a catalog adapter instead of a DOM probe: `ui_snapshot` / `ui_query` / `ui_act` delegate to the mounted components' own interfaces (see the ADR-0092 amendment), which no DOM-scraping layer over the old stack could offer. Basalt keeps its own adapter surface (compound parts, `data-slot`, token classes, absorbed vendor idioms such as nullable select values and string checkbox states), so features never see vendor shapes.

**Pin policy.** `@ui-sdk/core` and `@ui-sdk/react` are pinned exact (`0.1.0-beta.24`, no ranges) in the root catalog. Beta APIs may still change, so an upgrade is a deliberate `chore(ui):` commit: read the upstream changelog for the bump, re-vendor `.agents/skills/ui-sdk/` in the same commit, update the `basalt-ui` overlay cheat-sheet if a silent-failure rule changed, and re-run the adapter tests plus the `ui-primitives-smoke` scenario. If an upgrade is blocked by side effects beyond the adapter seam, stop and report — do not loosen the pin to make it install.

**Seam rule.** Lint `basalt/no-ui-sdk-imports-in-apps` (`oxlint-plugins/basalt-architecture.mjs`) enforces the seam mechanically: the renderer (`apps/desktop/src/renderer/`) may not import `@ui-sdk/*`, `@base-ui/*`, or `@radix-ui/*` directly, and `packages/ui` may import `@ui-sdk/*` only inside `src/components/ui/` adapter modules. The agent bridge (`shared/agent/bridge.ts`) is not a primitive consumer: it imports `createAgent` only through the adapter door (`@workspace/ui/components/ui/agent`, the one module that re-exports the vendor factory) so bridge and components share the vendor core copy — no lint disable needed. `packages/ui/components.json` records the registry style as `ui-sdk-nova`, matching shadcn's naming for this library.

**Bridge relationship to ADR-0092.** The bridge tools are ordinary catalog tools under ADR-0092, not a parallel door: one catalog row each, installed only behind the dev/bench dynamic-import gate, mutating steps behind the `VITE_AGENT_MUTATE=0` opt-out plus per-call confirm. Refs are component identities (accessible name and role in the mounted component tree); every action runs through the named component's interface. No generic eval, no DOM-click fallback.

**Animation CSS stays.** `tw-animate-css` is retained (App.css import, desktop devDependency, root catalog) because grep proves live uses of its utilities (`animate-in/out`, `fade-in/out`, `zoom-in/out`, `slide-in-from-*`): the `dialog`, `dropdown-menu`, `tooltip`, and `popup-surface` adapters; `ObsidianImportToast`, `RecoveryToast`, `IndexingToast`, and `ImageLightbox` in `packages/ui`; and `VaultTransitionOverlay` and `PluginNoticeContainer` in the renderer. Removing it without replacing those enter/exit animations would silently flatten popups and toasts, so it stays until each use is replaced and grep proves zero.

**Chunk band gates.** Vendor code is split along the adapter seam in `apps/desktop/vite/manualChunks.ts`: `ui-core` (shell-mounted basics plus shared popup engines), `ui-menu` (menu vendor, boot-transitive through shell-mounted dropdown adapters), and `ui-popup` (select/popover/dialog/calendar vendor, lazy features only). `apps/desktop/vite/chunks.test.ts` asserts the emitted bands and their byte ceilings, and that `ui-popup` never reaches the entry preload graph; a ceiling breach means a band absorbed a new primitive — re-measure and justify there, do not just raise. Excalidraw's own `@radix-ui`/`@floating-ui` transitive modules group in `excalidraw-vendor`, not in any ui-sdk band.

**Accepted residuals.** (1) The lint extractor sees the leading quasi of interpolated template specifiers, so a dynamically built specifier whose vendor prefix is not a literal head can evade it — a guardrail limit, accepted because the tree is grep-clean and adapters are the only sanctioned importers. (2) Long Tailwind class strings in adapters split mid-token across lines in a few places; the splits are inside string literals and harmless, but they make class greps miss fragments — accepted, not worth a formatter fight. (3) `packages/ui/README.md` named the deleted `TooltipProvider` in its module table; corrected in review loop 1 to the final adapter surfaces (no provider exists in ui-sdk).

**Rejected:** importing `@ui-sdk/*` from features (styling drift, two vendor copies); a second agent door beside the ADR-0092 catalog; keeping the old primitive packages "just in case" after zero live imports; removing `tw-animate-css` while its classes are live.

**Visibility outcome (review loop 1).** The pre-migration baseline found settings controls unnamed as a class: `SettingItem` rendered the setting name as a plain span with no `id`, and the control wrappers dropped label props, so names fell back to placeholder or current value. The fix landed in layers: `SettingItem` now publishes its name id and `SettingToggle`/`SettingDropdown`/`SettingSlider` consume it via `useSettingItemLabel()`; review loop 1 gave `SettingInput` the same treatment and explicit `aria-label`s to the settings search input and the spellcheck-language filter input. Lesson: an adapter seam does not name controls by itself — naming is a call-site contract, and the bridge snapshot is its regression oracle (the smoke scenario finds the settings switch, slider and select by name, acts, and reads the changed state back). The same smoke covers the graph context menu in Chromium: right-clicking a sampled node opens it at that point and Escape closes it, with focus resting on the page body while open until navigation moves it.

**Per-row tooltips (audit numbers, #393).** Every audited list is virtualized, so mounted tooltip count is bounded by viewport rows plus overscan, independent of vault size:

| Surface | Overscan / row height | Tooltips per mounted row | Decision |
| --- | --- | --- | --- |
| File tree | 8 / 26px | 1 (full path) | keep |
| Backlinks | 12 / 26px | 1 note, 1 mention, 2 unlinked | keep |
| Outgoing links | 12 / 30px | 1 link; 1 per candidate button | keep |
| Tag notes | 10 / 26px | 1 (full path) | keep |

A shared tooltip instance (`createTooltipController`) was rejected at current numbers: it changes the caller interface at all four sites for no measured mount-cost win. Revisit only if a surface loses virtualization or profiling shows tooltip mount cost.

**Module inventory.** Current adapter surface derived from `ls packages/ui/src/components/ui/ *.tsx` + `packages/ui/package.json` exports:

**Behavior adapters (ui-sdk + --sat-* token baking):**
accordion, alert-dialog, autocomplete, button, calendar, checkbox, combobox, context-menu, dialog, dialog-frame, dropdown-menu, input, label, menu-shared, popover, progress, popup-surface, scroll-area, search-input, segmented-control, select, separator, slider, switch, tabs, textarea, toggle, tooltip

**Plain-DOM (styling only, no popup/focus/selection behavior):**
badge, input-clear-button, spinner

**Shared seams:** `popup-placement` (pure placement resolvers and shared popup
types), `agent` (the UI SDK agent bridge re-export), `vanilla-primitive`
(framework-free primitive mounts for imperative surfaces, built on the vendor
core renderer seam).

**Domain composites kept outside the adapter seam, each for one reason:**
- sash (pointer-drag resize geometry)
- file-tree (virtualized domain tree)
- lightbox (fullscreen media viewer)
- the calendar feature's event grid `EventCalendarView` (a domain month grid, distinct from the Calendar date-picker adapter)
- the editor floating toolbar in `packages/editor` (CodeMirror-coordinate selection popover)
- the virtualized pickers (`palette-shell`, `file-picker`, `searchable-picker`, `command-palette` — virtualization plus domain filtering owned by callers)

**Chunk-gate note.** The per-band byte ceilings in `apps/desktop/vite/chunks.test.ts` run against an emitted renderer build (`describe.skipIf` when `apps/desktop/dist/renderer/index.html` is absent). CI builds the renderer and runs them on every PR (`.github/workflows/ci.yml`: `bun run build:renderer`, then `bun run test:bounded -- apps/desktop/vite/chunks.test.ts apps/desktop/vite/chunkGraph.test.ts`), so locally run them after `bun run build:renderer`, not in a bare test pass.

## Amendment: the editor context menu is imperative DOM (2026-12-19)

The editor's document context menu (`apps/desktop/src/renderer/features/editor/components/ContextMenu.tsx`) no longer renders through the `context-menu` adapter. React keeps only the state bridge (menu state in, command/label tree out); `contextMenuDom.ts` mounts one body-level fixed panel per level, places each against its trigger with viewport flipping and clamping (`lib/contextMenuPlacement.ts`), and owns roving focus, the menu keyboard model, typeahead, and dismissal. The panel markup keeps `data-slot="context-menu-content"` / `context-menu-sub-content` so the agent probes and the screenshot scenario address the same contract.

Why this surface and not the adapter: it is one pointer-anchored menu instance per open whose content is editor state, and its nested flyouts (`Insert ▸ Table ▸ size grid`) need explicit placement control; the imperative version opens without a React root or vendor popup machinery. The `context-menu` adapter remains the context menu for every other surface (file tree, graph, canvas, tabs, tags, bookmarks), so the seam rule and the module inventory above are unchanged. Table-size grid selection stays one rule for both paths (`isComposerGridOptionSelected`).

## Amendment: imperative prompt surfaces with vanilla primitive mounts (2026-12-19)

The prompt surfaces (command palette, quick switcher, shared file picker,
template picker, canvas note/asset pickers, and the Search modal header) move
from React trees to framework-free DOM in `packages/ui` driven by the existing
feature stores, command service, keybinding scopes and search APIs. This is a
second bounded exception to the adapter-only primitive rule: the prompt stack
owns only its shell/list/rows/highlighting/virtualization/reflow DOM and does
not authorize hand-rolled dialogs, popovers, menus, selects, toggles or inputs
for other surfaces. Every other surface keeps the adapters in the module
inventory above.

**Agent surface.** Imperative prompt controls stay visible to the agent bridge
through real UI SDK primitives rather than a parallel descriptor table or raw
DOM scraping. `packages/ui/src/components/ui/vanilla-primitive.ts` mounts the
vendor primitives (`toggle`, `input`, `button`, `segmented-control`, `dialog`)
on DOM elements with `@ui-sdk/core/renderer` part bindings, so `createAgent`'s
own registry sees the same component kind, accessible label, state keys and
actions as the React adapters. `ui_snapshot`, `ui_query` and `ui_act` continue
to delegate to those primitive interfaces. `vanilla-primitive.agent.test.ts`
pins the registration and action surface (`setValue`/`clear`/filled state,
`setPressed`, `setValue` on segmented controls, `press`, `setOpen` and dialog
button press); `bridge.vanilla.test.ts` pins the same tools against mounted
prompt surfaces. The prompt-parity scenario pins the live controls (`input`,
`File kind`, pin toggles) and dialog/input/listbox state; row-button actions
are pinned by the agent seam tests.

**Boundaries.** The exception covers prompt interaction chrome and rows,
including the chrome's DOM dialog wrapper registered through the vendor dialog
primitive. It does not cover general dialogs, popovers, menus, tooltips or
other UI SDK controls, and it does not permit app/renderer imports of
`@ui-sdk/*`: vanilla mounts live in the `packages/ui/src/components/ui/`
adapter folder without a package export entry and are consumed only by prompt
stack modules inside `packages/ui`. The frozen prompt DOM/ARIA and token
selectors stay the test seam; screenshots and the 25k packaged benchmark are
the acceptance gates.

**Guardrails.** `basalt/no-react-in-imperative-prompt` keeps the prompt,
file-picker and command-palette DOM modules (and the framework-free icon DOM
adapter) React-free; only the thin `PromptHeaderHost.tsx` and `FilePicker.tsx`
hosts may import React/JSX or the React icon adapter. Prompt adornments carry
semantic icon names and render through the shared DOM icon adapter
(`createIconSvg`), enforced codebase-wide by `basalt/no-adhoc-icon-dom`.
`basalt/no-adhoc-prompt-virtualizer` pins `PromptList.ts` to
`@tanstack/virtual-core`'s `Virtualizer` and rejects parallel virtualizers or
`@tanstack/react-virtual` in the prompt stack. `check-ui-contract` keeps the
deleted `nodeDom.ts`, prompt glyph wrapper and `promptVirtualizer.ts` paths
absent.
