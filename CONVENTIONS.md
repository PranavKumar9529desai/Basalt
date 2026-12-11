# Basalt Conventions — Frontend & Rust Backend

> Lazy doc: read it before touching renderer/`packages/` code (AGENTS.md §1).
> Every rule here binds agents and humans. 🚫 marks a hard error.
> Examples and rationale: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).

---

## 0. Guiding Principles

- **Cross-platform.** Linux, macOS, Windows. Platform seams isolated in one module (e.g. `platform.rs`), never scattered.
- **Single-person project.** Obvious over clever; boring over novel; no indirection without payoff.
- **Modular.** One job per module, explicit imports, no dead code, no parallel implementations. If a change needs three files to explain itself, the design is wrong.
- **No legacy code.** Replacements delete the old implementation in the same change. Persisted-data migration is the only compatibility code.
- **Doc economy + caps:** §15.

## 1. Naming & Layout

- Components: `PascalCase.tsx` named after the exported component.
- Hooks: `useThing.ts` exporting `useThing`.
- Types: `types.ts` inside the feature (never `.types.ts`, `-types.ts`).
- Folders: kebab-case for multi-word (`app-shell/`), single word otherwise. Domain folders are nouns (`vault/`, not `file-tree/`).
- Every feature folder has `index.ts` (+ `.tsx` when it re-exports components). Other layers import only that barrel.
- Domain-foldered modules don't repeat the folder in the filename (`frontmatter/widget.ts`, not `frontmatter/frontmatter-widget.ts`). Package modules use `{concern}-{role}` (`table-source.ts`, `table-render.ts`).
- A file is named after the one thing it exports:

| Kind | Name | Example |
| --- | --- | --- |
| Component | `PascalCase.tsx` | `FileExplorer.tsx` |
| Hook | `useThing.ts` | `useVaultTree.ts` |
| Store | `store.ts` / `store/index.ts` | `store/index.ts` |
| Commands | `lib/commands.ts` | `features/search/lib/commands.ts` |
| Pure helper | `camelCase.ts`, one job | `lib/treeIndex.ts` |
| Test | beside its subject | `useVaultTree.test.ts` |

- **Vocabulary is reserved.** The full lexicon is [`GLOSSARY.md`](./GLOSSARY.md). Lint enforces only `sidebar` → dock and noun `strip` → dock-group strip (`no-sidebar-vocabulary`, `no-strip-vocabulary`); the rest is guidance, not lint. One concept, one word: introduce no synonyms.
- `group`, `panel`, and `session` are not names for tab containers or editor state (guidance; see above).
- In Bases, use the qualified terms base file, base view, base leaf, base property, base result, and config patch; **view** alone keeps its side-dock meaning.
- **Name states what it owns**, not where it sits: `useActiveNoteStore` ✅, `useFocusedPaneStore` ❌.
- **Registered dock view components are named `<Thing>View`** (`FileExplorerView`, `BacklinksView`, `TagsView`). The suffix belongs to dock views, not leaves.
- **Registry-first.** Dock panels and tab content are both unified `viewRegistry` entries (`ViewDescriptor`, `packages/views/src/types/descriptor.ts`), registered via top-level `viewRegistry.register` in `app-shell/registrations.ts`. No component switches in the shell; chrome capabilities (`canRename`, `canToggleMode`) are flags on `ViewDescriptor`.
- **No unwired exports.** Exported means imported; otherwise delete it.
- **A dead concept is renamed everywhere immediately** — a retired idea must not survive inside a name.
- **Commands:** `packages/commands/src/commands.json` is the single source of truth for command IDs, names (`name` field), categories, and icons. Every user-triggerable action targetable by a keybinding or the palette is declared there. `registerAction` (`packages/keybindings/src/keybinding-service.ts`) is live API for plain actions — prefer a declared command over ad-hoc registration; it is not deprecated.
- **Icons:** every icon comes from the shared glyph registry at `@workspace/ui/components/icons` (ADR-115). 🚫 No third-party icon library imports in `apps/`, `features/`, `shared/`, `app-shell/`, or other packages. Add geometry under `packages/ui/src/components/icons/glyphs/` and consume it by semantic name through `Icon` / `resolveIcon` / `glyphSvg`.
- **Keybinding scopes:** modals, overlays, and palettes trap keys (`Escape`) by pushing an isolated scope (`keybindingService.pushScope(undefined, "MyModal", true)`) and popping it on unmount. Never a flat global boolean.
- **Standard feature layout:** `index.ts · types.ts · lib/ · store/ · hooks/ · components/`. Feature commands live in `lib/commands.ts`; non-UI context definitions in `lib/`; pure logic in `lib/`, never in components or hooks; Zustand stores in `store/` (`store/index.ts` when several).

File map by folder: [`docs/conventions/file-org.md`](./docs/conventions/file-org.md).

## 2. Layer Architecture

- **packages/ui/** primitives: props in, DOM out. No host runtime, IPC, business state, or `electron`.
- **features/** domain logic: hooks, stores, IPC calls. No cross-feature imports (type-only `types.ts` exempt, never re-exported).
- **shared/** cross-feature orchestration for anything importing 2+ features. Never in a feature, never in `app-shell/`.
- **app-shell/** thin glue: layout composition, providers, registrations.
- **routes/** TanStack Router, exactly one route.

Downward only, no exception: `packages/` → `features/` → `shared/` → `app-shell/` → `routes/`.

🚫 `features/` never imports `shared/`, `app-shell/`, `routes/`. 🚫 `shared/` never imports `app-shell/` or `routes/`. 🚫 `packages/` never imports `apps/`. Cross-cutting pure utilities belong in `@workspace/ui` (`packages/ui/src/lib/`), never `shared/`.

**Budgets (smell signals, not hard limits):** cohesion, not line count. A file over budget with one responsibility stays whole; a file at budget that interleaves jobs splits. The numbers (4 hooks / 2 stores / 15 exports / 200-150-300 lines) and rationale live in [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § File budgets.

**Lazy leaf boundaries (startup TTI):** heavy runtimes never land in the root entry chunk. The oxlint `no-heavy-vendor-in-shell` rule covers `@excalidraw/*`, `mermaid`, `@xyflow/*`, and `katex` in shell/shared/routes; `@codemirror/*` is caught only by vite `assertCleanEntryPreload` (`apps/desktop/vite/plugins.ts`, wired in `vite.config.ts`; forbids entry-chunk preload of `codemirror-vendor`/`editor-controller` and the other heavy vendors) — violations fail `bun run build`. (1) UI components export no domain constants/tokens/regexes — a caller importing one would pull the heavy dep. (2) Cross-feature service hooks dynamically `await import(...)` heavy feature methods instead of statically importing the barrel.

**Machine-checked, not advice.** Machine-checked: rules in `.oxlintrc.json` + `oxlint-plugins/basalt-architecture.mjs` (25 `basalt/*` rules, verified count); lint steps = `lint` script in root `package.json`. `basalt/max-file-lines` is warn-level in `.oxlintrc.json`; the hard gate is the `check-file-budget.mjs` ledger.

**Implication:** never "fix" a violation silently. Route the import or name through the canonical surface the rule names. If a rule is wrong, update rule + `.oxlintrc.json` together; never bypass with an unreasoned disable. New architecture rules are added after a real violation exists (bug → rule), never speculatively.

**Barrels are pure.** Importing an `index.ts` or route entry executes nothing. `app-shell/contributions.ts` exposes only `runBootContributions()` (boot wiring: keybinding persistence, command contribution, base opener, benchmarks). View registration is top-level `viewRegistry.register(...)` calls in `app-shell/registrations.ts`, pulled in by side-effect import (`import "./registrations"` in `AppShell.tsx`). Adding a view means adding a `viewRegistry.register` there, not a `register*()` export.

**Listeners are disposable.** Pick the primitive by what the key means:

| Situation | Use |
| --- | --- |
| App-level shortcut, or close-this-layer on Escape | `useKeybindingScope` (`@workspace/keybindings`) |
| Leaf-local keymap that ignores typing | `useEventListener` with an input-target guard |
| Any other DOM event in a component | `useEventListener` (`@workspace/utils`) |
| Imperative class or service | `DisposableStore#addEventListener` |
| Popover/menu/select/dialog dismissal | the `@workspace/ui` primitive (UI SDK owns Escape precedence) |
| Inline editing in one focused input | plain `onKeyDown` prop |

A hand-written `addEventListener`/`removeEventListener` pair is acceptable only when the listener must attach synchronously inside `pointerdown` (drag gestures). `{ once: true }` is exempt — the browser detaches it.

**`shared/` mirrors `features/`:** `actions/`, `agent/`, `benchmarks/`, `commands/`, `components/`, `events/`, `file-dnd/`, `gestures/`, `hooks/`, `perf/`, `services/`, `session/`, `stores/`. Only `index.ts` sits at the root. A file's folder answers "what kind of thing is this", not "which feature mentioned it first".

## 3. State Management

Decision tree: local UI state → `useState`; shared UI state → Zustand; server/data state → `invoke()` in hooks; vault-derived reads → the owning feature store fed by `AppEventBridge` (ADR-107); heavy derived state → `useMemo` in the hook.

- One store per feature, not one per slice; per-leaf multi-instance views use `createStore` + a React Context holding the store ref (TkDodo pattern, e.g. `GraphLeafContext`). Store exports actions + selectors; components never call `set()`.
- Read with selectors: `useTabsStore(s => s.tabs)`, never object destructuring.
- Vault-scoped caches (`graph/layoutCache`, Rust Moka `body_cache` / link caches) clear or re-key on vault switch. `basalt.theme` in `localStorage` (`index.html` pre-paint bootstrap) is a disposable cache only, synced from `config.json`.
- 🚫 Never create a store that mirrors another store's state (`editorSessionsStore` was deleted for this).
- 🚫 No sync-store-to-UI effect copying hook state into a store. Pass data through props or read the hook at a shared parent.

**Persistence:** Basalt has native transactional storage (`WorkspaceDb`, `VaultDb`).

- 🚫 Never use webview `localStorage`/`sessionStorage` for workspace state, preferences, pins, bookmarks, or layout. Chromium may wipe it, it does not travel with the vault, and it has no ACID guarantees.
- Vault-scoped state (tabs, panes, docks, tree expansion, pinned commands) persists to `WorkspaceDb` (`.basalt/workspace.redb`) via `save_workspace_state` (ADR-056 / ADR-126).
- Global app state (theme, known vaults) persists to `app_data_dir()/config.json`.
- Vault-interoperable metadata persists as `.basalt/bookmarks.json` / `.obsidian/bookmarks.json` and `.basalt/hotkeys.json` / `.obsidian/hotkeys.json`.

## 4. Components

- **`packages/ui/`**: props in, DOM out. Internal state allowed (hover, open/close, animation); refs for measurement; handlers call prop callbacks. Never `invoke()`.
- **`features/` components**: thin — call hooks, pass data to primitives. 🚫 No `invoke()` inside a component; use a hook.
- **`app-shell/` components**: import only feature barrels, compose features, pass callbacks. Under 200 lines, no orchestration.
- 🚫 Named exports only across `packages/` and `apps/desktop/`; `export default` is forbidden for components and modules. Named exports keep symbol names stable and machine-searchable.

## 5. Styling

- 🚫 Colors come only from `--sat-*` tokens. Families: `--sat-surface-*`, `--sat-text-*`, `--sat-accent-*`, `--sat-layout-*`, `--sat-state-*`, `--sat-editor-*`. No palette classes, no hex, no `bg-[#…]`.
- 🚫 Tailwind is layout/spacing only (`flex`, `gap-2`, `p-4`, `grid`, `w-full`); colors go through tokens.
- The token contract (three layers, alias-never-copy, one meaning per name) is ADR-001.

### shadcn-style primitives are mandatory

`Button`, `Input`, `Dialog`, `ScrollArea`, `Separator`, `Tooltip`, `ContextMenu`, `Command`, etc. from `packages/ui/src/components/ui/` — shadcn-style wrappers on UI SDK (`@ui-sdk/*` stays inside `packages/ui/`).

- 🚫 Never import `@ui-sdk/*` (or any direct `@radix-ui/*`) from `apps/` (except the agent bridge, ADR-0136) — vendor imports live only in `packages/ui/src/components/ui/` adapters (lint-enforced, ADR-0136); the `basalt-ui` skill is the seam map. If a wrapper is missing (e.g. `switch`, `slider`), add it to `packages/ui/src/components/ui/` first, then consume it.
- 🚫 Never hand-roll a dialog, modal, context menu, or dropdown where a primitive exists. Modal chrome means `Dialog`; context menus mean `ContextMenu`.
- 🚫 No `title=` tooltips on interactive controls — use `Tooltip` (ui-sdk needs no provider).
- ✅ Raw elements allowed: modal backdrop buttons (`aria-hidden`, `tabIndex={-1}`), the `SplitPane` sash, `<input type="date">`, hidden/color form fields, and editor chrome (`InlineTitle`, `ScrollContainer`, `StatusLine`).
- ✅ New primitives and features use shadcn from day one. Migration of hand-rolled UI is complete (ADR-001) and permanent.

The ui-sdk-import, raw-button, and raw-input bullets are lint errors (`no-ui-sdk-imports-in-apps`, `no-raw-button-in-apps`, `no-raw-input-in-apps`); the hand-rolled-dialog rule is structural. Disables name the exempt category (`-- Modal backdrop`, `-- SplitPane sash`, `-- Editor chrome`); a disable for a migratable site is itself a violation — delete the site.

### Typography is a role, not a size

Chrome type uses one class per role, carrying size and tracking. Prose uses `--sat-editor-*` roles. Neither a pixel size nor a tracking value belongs in a component (ADR-009).

- Roles: `sat-type-micro` (10px), `sat-type-label` (11px), `sat-type-compact` (12px), `sat-type-body` (13px), `sat-type-title` (15px), `sat-type-display` (20px); tracking follows size, small type gets air, large gets tightened.
- Sizes live in `packages/theme/tokens/base.json` → `type.*`; role classes in `packages/ui/src/styles/typography.css`.
- 🚫 Machine-rejected by `basalt/no-adhoc-font-size`: px, rem, raw numbers, and Tailwind's named ramp (`text-xs`/`text-sm`/`text-base`).
- Prose: `--sat-editor-font-size` (16px), `--sat-type-leading-prose` (1.6), `--sat-editor-readable-width` (700px), heading scale `--sat-editor-h1..h6-size`, face `--sat-font-prose`. Callouts, table widgets, and previews use those heading tokens, never their own em ladder.
- Line height stays with chrome components (rows are height-constrained); prose leading is the token above. `em`/`%` are allowed where text scales with context; `px`, `rem`, and raw numbers are not. Canvas element `fontSize` and PDF points are exempt (not CSS type).

## 6. Code to Delete Immediately

| Pattern | Example |
| --- | --- |
| Stale example files | `simple-component.tsx` |
| Duplicate implementations | two `scroll-area.tsx` |
| Dead stores | store with no subscriber that needs it |
| Mirror stores | store copying another hook's state |
| Unused extension systems | `registerSection` with no plugins |
| Console fallbacks | `if (fn) fn(); else console.log(...)` |
| Re-export chains >1 hop | `layout/index.tsx` that only re-exports features |
| Banner/box comments | ASCII headers and file-top essays (§8) |

## 7. TypeScript & Performance

- 🚫 No `any`: use `unknown` and narrow with type guards.
- Prefer `interface` for object shapes; `type` only for unions/intersections.
- Virtualize lists over ~100 items (`@tanstack/react-virtual`): file trees, search results, backlinks. 🚫 Never mount `DropdownMenu`, `ContextMenu`, `ScrollArea`, or `Dialog` per row — portals, window listeners, and ResizeObservers per row cause DOM explosions and forced reflow.
- At most one tooltip per row, only for information the row cannot show (full path, truncated name); never restate visible text. Native `title=` is never a tooltip; disable tooltips during inline editing; use the shell provider delay (400 ms).
- 🚫 Never call `invoke()` N times in a loop when one batched call works.
- Non-critical panels load through `lazy()` + `Suspense`.
- Rust analytical queries triggered by navigation reject stopwords under 3 characters and bound disk scans (`take(100)`, Rayon `par_iter()`), never unbounded sequential reads.
- Note switching is memory-to-memory: `EditorController.showTab` never synchronously awaits file writes, Tantivy indexing, or redb syncs; dirty state is captured in the in-memory cache and flushed in the background.

## 8. Comments

- 🚫 No banner/box comments, no ASCII section headers, no file-top essays. Put a short doc comment on the thing itself. Comments explain code, never the conversation (no `ponytail:`, `TEMP`, "as discussed", "per request").
- A comment answers a question the code raises but cannot answer: why this approach over the obvious alternative, an invariant other code depends on, a non-obvious constraint. If it restates the code, delete it.
- ADR references are provenance, not explanation. State the reasoning inline, cite the ADR afterwards; the comment must stand alone when the ADR is renamed or superseded.
- Normative words in comments (`must`, `never`, `always`, `should`, `prefer`, `avoid`, `invariant`) are ratcheted by `scripts/checks/check-comment-norms.mjs`: move the norm into a lint rule or a doc, then tighten the ledger.

## 9. File Organization

Per-folder map: [`docs/conventions/file-org.md`](./docs/conventions/file-org.md). Compact repo tree: [`README.md`](./README.md).

## 10. Commit Messages

```
type(scope): description
type: feat | fix | refactor | chore | docs | style | perf
scope: app-shell | editor | tabs | vault | search | settings | ui | packages | rust | plugins
```

## 11–14. Backend, Utilities, Testing

- **Rust** (error types, wire contract, `Vault` naming, module layout, budgets, newtypes, macros, perf, dependency direction, pre-implementation checklist): [`docs/conventions/rust.md`](./docs/conventions/rust.md).
- **Shared frontend utilities** (`basename`, `stemOf`, `is<Kind>Path`, `normalizePath`, anti-patterns): [`docs/conventions/shared-utils.md`](./docs/conventions/shared-utils.md).
- **Testing** (placement, shared helpers, what tests may assert, custom assertions, CI): [`docs/conventions/testing.md`](./docs/conventions/testing.md).
- **Frontend examples and rationale** (code samples for §1–§8, typography table, budgets reasoning): [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).



## 15a. T27 Agent Decision Rules (pointer-style, context-doc caps)

- **toggle vs segmented vs radio**: radio is a no-go (no shipped adapter); toggle owns pressed semantics via Toggle adapter; segmentedControl is the shipped adapter for single-select rows (basalt/no-bridge-token-classes guards token classes).

- **combobox policy**: ship the autocomplete adapter (FilterValueInput) as the canonical surface; use combobox/autocomplete adapters for typed input; never hand-roll portal/positioning — the adapter absorbs it.

- **alert-dialog semantics**: ConfirmDialog on the alert-dialog adapter uses explicit `data-agent-confirm` sentences; pending actions refuse Escape; destructive deletals surface inline errors rather than silent close.

- **per-row mount budget**: at most one popup/menu/tooltip per data row outside virtualization; virtualized per-row tooltips are accepted per ADR-0136; closed menu/popover per row is a no-go.

- **sat-token baking rules**: adapters bake `--sat-*` tokens (basalt/no-bridge-token-classes enforces this). No shadcn token classes (`bg-primary`, etc.) in adapter string/className literals or `cn()`/`cva()` templates.

- **SearchInput is the only search field**: all search-like inputs should resolve to the canonical SearchInput adapter; no clone constructions (PaneFilterInput, inline copies) — they are guardrailed away.
## 15. Doc Economy

`AGENTS.md` and `CONVENTIONS.md` load every session; `GLOSSARY.md` is read on demand and stays at the root (skills resolve it by that path). Everything else is lazy detail under `docs/conventions/` and `docs/adr/`.

- Cap: this file ≤ 24 KiB, `AGENTS.md` ≤ 16 KiB (`check-context-docs.mjs` in `bun run lint`).
- Only behavior-changing rules belong here; examples/rationale go to `docs/conventions/frontend.md`; domain terms to `GLOSSARY.md`.
- Critical rules stay near the top.
