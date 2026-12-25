# UI SDK primitive seam

> **Amended by [ADR-0151](0151-vanilla-ui-signals-basalt-view.md):**
> `vanilla-primitive/` is the primary control layer over pinned `@ui-sdk/core`;
> one adapter module owns all private renderer imports (including dialogs);
> the agent bridge imports `@ui-sdk/core/agent`; first-party React adapters are
> deleted (Stage 4); `@ui-sdk/web` spike recorded in
> `docs/improvements/final-workspace-architecture/decisions/ui-sdk-web-spike.md`. Attribute merge,
> dialog cleanup, dynamic segmented items, and agent parity tests are required.

- Status: accepted; Stage 4 amended (ADR-0151)
- Amends: ADR-0001 (primitive-import line), ADR-0092 (agent bridge tools)

> **Stage 4 amendment (current reality, 2026-12):** `@ui-sdk/react` is removed
> from the workspace; only `@ui-sdk/core` remains pinned. The first-party React
> `.tsx` adapters and React hosts (`PromptHeaderHost.tsx`, `FilePicker.tsx`,
> and all `packages/ui/src/components/ui/*.tsx` adapters) were deleted. Live
> controls are the framework-free `packages/ui/src/components/ui/vanilla-primitive/`
> DOM mounts over `@ui-sdk/core` plus pure DOM/class helpers (ADR-0151). Treat
> present-tense React adapter/provider/host statements and the old module
> inventory in the body below as historical rationale for choosing the vendor
> core and agent contract, not as the current file list.

Originally Basalt's headless primitives were `@ui-sdk/react` / `@ui-sdk/core`,
consumed only through adapter modules in `packages/ui/src/components/ui/` that
baked in the `--sat-*` token contract. Callers imported
`@workspace/ui/components/ui/<name>` and never the vendor package, replacing the
previous Base UI + Radix stack (whose manifests, catalog entry, and direct
imports were deleted). Stage 4 kept the `@ui-sdk/core` primitive/agent contract
while deleting React from first-party code.

**Why UI SDK.** The switch is behavior-first: ui-sdk ships framework-free behaviors (popup, selection, typeahead, focus, keyboard) in `@ui-sdk/core` with thin React parts, and its components are agent-addressable by construction — named controls with inspectable state and actions. That made the agent bridge a catalog adapter instead of a DOM probe: `ui_snapshot` / `ui_query` / `ui_act` delegate to the mounted components' own interfaces (see the ADR-0092 amendment), which no DOM-scraping layer over the old stack could offer. Basalt keeps its own adapter surface (compound parts, `data-slot`, token classes, absorbed vendor idioms such as nullable select values and string checkbox states), so features never see vendor shapes.

**Pin policy.** `@ui-sdk/core` is pinned exact (`0.1.0-beta.24`, no ranges) in the root catalog; `@ui-sdk/react` was deleted in Stage 4. Beta APIs may still change, so an upgrade is a deliberate `chore(ui):` commit: read the upstream changelog for the bump, re-vendor `.agents/skills/ui-sdk/` in the same commit, update the `basalt-ui` overlay cheat-sheet if a silent-failure rule changed, and re-run the `vanilla-primitive` agent parity tests plus the `ui-primitives-smoke` scenario. If an upgrade is blocked by side effects beyond the renderer adapter seam, stop and report — do not loosen the pin to make it install.

**Seam rule.** Lint `basalt/no-ui-sdk-imports-in-apps` (`oxlint-plugins/basalt-architecture.mjs`) enforces the seam mechanically: the renderer (`apps/desktop/src/`) may not import `@ui-sdk/*`, `@base-ui/*`, or `@radix-ui/*` directly (the agent bridge's `@ui-sdk/core/agent` door excepted), and `packages/ui` may import `@ui-sdk/*` only inside `src/components/ui/vanilla-primitive/` (through `renderer-adapter.ts`) and `src/components/ui/agent.ts`. The agent bridge (`shared/agent/bridge.ts`) imports `createAgent` only through `@workspace/ui/components/ui/agent`, sharing the vendor core copy with the vanilla primitives — no lint disable needed.

**Bridge relationship to ADR-0092.** The bridge tools are ordinary catalog tools under ADR-0092, not a parallel door: one catalog row each, installed only behind the dev/bench dynamic-import gate, mutating steps behind the `VITE_AGENT_MUTATE=0` opt-out plus per-call confirm. Refs are component identities (accessible name and role in the mounted component tree); every action runs through the named component's interface. No generic eval, no DOM-click fallback.

**Animation CSS stays.** `tw-animate-css` is retained (App.css import, desktop devDependency, root catalog) because its utilities (`animate-in/out`, `fade-in/out`, `zoom-in/out`, `slide-in-from-*`) remain live in `packages/ui`: `lib/dialogClasses.ts`, `ui/popup-placement.ts`, `ConfirmDialog.native.ts`, and the `IndexingToast`/`ObsidianImportToast`/`RecoveryToast`/`ImageLightbox` native mounts (plus renderer overlays still using the shared classes). Removing it without replacing those enter/exit animations would silently flatten dialogs, popups, and toasts.

**Chunk band gates (Stage 4).** `apps/desktop/vite/manualChunks.ts` pins framework-free `@ui-sdk/core` in its own `ui-sdk-core` chunk; first-party React adapters were deleted. Vendor groups are `react-vendor` (lazy vendor islands/escape root only), `xyflow-vendor`, `excalidraw-vendor`, `mermaid-vendor`, `codemirror-vendor`, `tanstack-vendor`, `app-shared`, `editor-controller`, `early-ipc`, and `icons`. Excalidraw's own `@radix-ui`/`@floating-ui` transitive modules group in `excalidraw-vendor`. `apps/desktop/vite/chunks.test.ts` asserts the emitted bands, their byte ceilings, and that no React/vendor chunk reaches the entry preload graph; a ceiling breach means a band absorbed a new dependency — re-measure and justify there, do not just raise.

**Accepted residuals.** (1) The lint extractor sees the leading quasi of interpolated template specifiers, so a dynamically built specifier whose vendor prefix is not a literal head can evade it — a guardrail limit, accepted because the tree is grep-clean and the vanilla-primitive folder/agent door are the only sanctioned importers. (2) Long Tailwind class strings in DOM helpers split mid-token across lines in a few places; the splits are inside string literals and harmless, but they make class greps miss fragments — accepted, not worth a formatter fight. (3) `packages/ui/README.md` was rewritten in Stage 4 review to list the real vanilla-primitive/DOM surfaces instead of the deleted adapters.

**Rejected:** importing `@ui-sdk/*` from features (styling drift, two vendor copies); a second agent door beside the ADR-0092 catalog; keeping the old primitive packages "just in case" after zero live imports; removing `tw-animate-css` while its classes are live.

**Visibility outcome (review loop 1).** The pre-migration baseline found settings controls unnamed as a class: `SettingItem` rendered the setting name as a plain span with no `id`, and the control wrappers dropped label props, so names fell back to placeholder or current value. The fix landed in layers: `SettingItem` now publishes its name id and `SettingToggle`/`SettingDropdown`/`SettingSlider` consume it via `useSettingItemLabel()`; review loop 1 gave `SettingInput` the same treatment and explicit `aria-label`s to the settings search input and the spellcheck-language filter input. Lesson: an adapter seam does not name controls by itself — naming is a call-site contract, and the bridge snapshot is its regression oracle (the smoke scenario finds the settings switch, slider and select by name, acts, and reads the changed state back). The same smoke covers the graph context menu in Chromium: right-clicking a sampled node opens it at that point and Escape closes it, with focus resting on the page body while open until navigation moves it.

**Per-row tooltips (audit numbers, #393; tooltips now mount via `mountVanillaTooltip`).** Every audited list is virtualized, so mounted tooltip count is bounded by viewport rows plus overscan, independent of vault size:

| Surface | Overscan / row height | Tooltips per mounted row | Decision |
| --- | --- | --- | --- |
| File tree | 8 / 26px | 1 (full path) | keep |
| Backlinks | 12 / 26px | 1 note, 1 mention, 2 unlinked | keep |
| Outgoing links | 12 / 30px | 1 link; 1 per candidate button | keep |
| Tag notes | 10 / 26px | 1 (full path) | keep |

A shared tooltip controller instance was rejected at current numbers: it changes the caller interface at all four sites for no measured mount-cost win. Revisit only if a surface loses virtualization or profiling shows tooltip mount cost.

**Module inventory (Stage 4 current surface).** Derived from `packages/ui/src/components/ui/` and `packages/ui/package.json` exports:

**Framework-free vanilla primitive mounts (`vanilla-primitive/`):**
`mountVanillaButton`, `mountVanillaInput`, `mountVanillaSegmentedControl`,
`mountVanillaToggle`, `mountVanillaDialog`, `mountVanillaMenu`,
`mountVanillaTooltip`, `mountVanillaPopover`, `mountVanillaSelect`,
`mountVanillaSwitch`, `mountVanillaCheckbox`, `mountVanillaSlider`,
`mountVanillaProgress` (+ option/control types), all backed by one private
renderer adapter (`vanilla-primitive/renderer-adapter.ts`).

**Pure DOM/class helpers (no React):**
`ui/button.ts` (`buttonVariants`), `ui/input-clear-button.ts`
(`createInputClearButtonElement`), `ui/segmented-control.ts` (class builders),
`ui/toggle.ts` (`toggleClassName`), `ui/popup-placement.ts` (placement/class
resolvers), `ui/agent.ts` (the UI SDK agent-factory door).

**Domain DOM surfaces/composites kept outside the primitive folder:**
`prompt/` (PromptShell/Header/Footer/List/Nav/TemplatePickerSurface + DOM
helpers), `command-palette/`, `file-picker/`, `file-tree/` (types only; native
explorer lives in `app-shell/views/`), `tabs/` (types/styles/reflow geometry),
`icons/` (pure re-exports from `@workspace/icons`), `confirm-dialog/`,
`lightbox/`, `indexing-toast/`, `obsidian-import-toast/`, `recovery-toast/`,
`theme-preview/`, `brand/`, `window-controls/`, `dock/` (geometry helpers),
`sash/` (border helpers), `palette-shell/` (highlight helpers),
`searchable-picker/` (reorder + types), `preview.ts`, `benchmarkTiming.ts`, and
`vanillaStore.ts`.

The deleted `.tsx` React adapters listed in earlier revisions (`accordion`,
`alert-dialog`, `autocomplete`, `badge`, `button`, `calendar`, `checkbox`,
`combobox`, `context-menu`, `dialog`, `dialog-frame`, `dropdown-menu`, `input`,
`label`, `menu-shared`, `popover`, `progress`, `popup-surface`, `scroll-area`,
`search-input`, `segmented-control`, `select`, `separator`, `slider`, `spinner`,
`switch`, `tabs`, `textarea`, `toggle`, `tooltip`) are absent and may not be
recreated; `check-ui-contract.mjs` bans first-party `.tsx`/`.jsx` and React
imports.

**Chunk-gate note.** The per-band byte ceilings in `apps/desktop/vite/chunks.test.ts` run against an emitted renderer build (`describe.skipIf` when `apps/desktop/dist/renderer/index.html` is absent). CI builds the renderer and runs them on every PR (`.github/workflows/ci.yml`: `bun run build:renderer`, then `bun run test:bounded -- apps/desktop/vite/chunks.test.ts apps/desktop/vite/chunkGraph.test.ts`), so locally run them after `bun run build:renderer`, not in a bare test pass.

## Amendment: the editor context menu is imperative DOM (2026-12-19; Stage 4 final)

The editor's document context menu (`apps/desktop/src/renderer/features/editor/lib/controller/leafContextMenu.ts` / `lib/contextMenuPlacement.ts`) is framework-free imperative DOM. One body-level fixed panel mounts per level, places against its trigger with viewport flipping/clamping, and owns roving focus, the menu keyboard model, typeahead, and dismissal. Panel markup keeps `data-slot="context-menu-content"` / `context-menu-sub-content` for the agent probes and screenshot scenario. No React context-menu adapter remains; all first-party menus use `mountVanillaMenu` or shared DOM menus, while vendor islands use their own vendored HTML with documented coverage limits. Table-size grid selection stays one rule (`isComposerGridOptionSelected`).

## Amendment: imperative prompt surfaces with vanilla primitive mounts (2026-12-19; Stage 4 final)

The prompt surfaces (command palette, quick switcher, shared file picker,
template picker, canvas note/asset pickers, and the Search modal header) are
framework-free DOM in `packages/ui` driven by runtime stores, command service,
keybinding scopes, and search APIs. Stage 4 made this vanilla primitive seam
the canonical first-party control layer (ADR-0151): the prompt stack owns its
shell/list/rows/highlighting/virtualization/reflow DOM, and all first-party
controls use vanilla mounts or token-baked DOM helpers; the old React
`PromptHeaderHost.tsx`/`FilePicker.tsx` hosts and `.tsx` adapters are deleted.

**Agent surface.** Controls stay visible to the agent bridge through real UI
SDK primitives rather than a parallel descriptor table or raw DOM scraping.
`packages/ui/src/components/ui/vanilla-primitive/` mounts the vendor primitives
(`toggle`, `input`, `button`, `segmented-control`, `dialog`, `menu`, `tooltip`,
`popover`, `select`, `switch`, `checkbox`, `slider`, `progress`) on DOM
elements with `@ui-sdk/core` part bindings, so `createAgent`'s own registry sees
the same component kind, accessible label, state keys and actions.
`ui_snapshot`, `ui_query` and `ui_act` delegate to those primitive interfaces.
`vanilla-primitive.agent.test.ts` pins the registration and action surface
(`setValue`/`clear`/filled state, `setPressed`, `setValue` on segmented
controls, `press`, `setOpen` and dialog button press); `bridge.vanilla.test.ts`
pins the same tools against mounted prompt surfaces. The prompt-parity scenario
pins the live controls (`input`, `File kind`, pin toggles) and
dialog/input/listbox state; row-button actions are pinned by the agent seam
tests.

**Boundaries.** Vanilla mounts are the public control seam: `package.json`
exports `./components/ui/vanilla-primitive` for app/feature consumers and
`./components/ui/agent` for the agent bridge. App/renderer code never imports
`@ui-sdk/*`; private renderer imports stay inside the one
`vanilla-primitive/renderer-adapter.ts` module. The frozen prompt DOM/ARIA and
token selectors stay the test seam; screenshots and the 25k packaged benchmark
are the acceptance gates.

**Guardrails.** `basalt/no-react-in-imperative-prompt` keeps the prompt,
file-picker and command-palette DOM modules (and the framework-free icon DOM
adapter) React-free; first-party `.tsx`/JSX is banned entirely outside the
vendor islands (`check-ui-contract.mjs`). Prompt adornments carry semantic
icon names and render through the shared DOM icon adapter (`createIconSvg`),
enforced codebase-wide by `basalt/no-adhoc-icon-dom`.
`basalt/no-adhoc-prompt-virtualizer` pins `PromptList.ts` to
`@tanstack/virtual-core`'s `Virtualizer` and rejects parallel virtualizers or
`@tanstack/react-virtual` in the prompt stack. `check-ui-contract` keeps the
deleted `nodeDom.ts`, prompt glyph wrapper and `promptVirtualizer.ts` paths
absent.
