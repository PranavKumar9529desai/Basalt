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

- **Vocabulary is reserved.** The full lexicon is [`GLOSSARY.md`](./GLOSSARY.md). Lint enforces only `sidebar` → dock and noun `strip` → tab strip (`no-sidebar-vocabulary`, `no-strip-vocabulary`); the rest is guidance, not lint. One concept, one word: introduce no synonyms.
- `group`, `panel`, and `session` are not names for tab containers or editor state (guidance; see above).
- In Bases, use the qualified terms base file, base view, base leaf, base property, base result, and config patch; **view** alone means the registered surface (`view descriptor`) in any pane or sidedock.
- **Name states what it owns**, not where it sits: `useActiveNote` ✅, `useFocusedPaneStore` ❌.
- **Registered view components are named `<Thing>View`** (`FileExplorerView`, `BacklinksView`, `TagsView`). The suffix belongs to views, not leaves.
- **Registry-first.** Every surface — note, canvas, graph, base, asset, File Explorer, Backlinks, Outline, Calendar, Bookmarks, Search, Tags, plugin iframe — is one `ViewDescriptor` (`packages/views/src/types/descriptor.ts`) on `app.views`, registered in `app-shell/registrations.ts`. No component switches in the shell; chrome capabilities (`canRename`, `canToggleMode`) are flags, and `navigation: boolean` decides whether a focused leaf takes the active note target (ADR-0139).
- **No unwired exports.** Exported means imported; otherwise delete it.
- **A dead concept is renamed everywhere immediately** — a retired idea must not survive inside a name.
- **Commands:** `packages/commands/src/commands.json` is the single source of truth for command IDs, names (`name` field), categories, and icons. Every user-triggerable action targetable by a keybinding or the palette is declared there. Handlers are declared in TS with `commandDeclaration`/`defineCommand` and contributed through `ContributionHost`; `commandService` and `keybindingService` are module services (not fields on `App`). `registerAction` is not the path for new features.
- **Icons:** every icon comes from the shared icons module at `@workspace/ui/components/icons` (ADR-115). 🚫 No third-party icon library imports in `apps/`, `features/`, `shared/`, `app-shell/`, or other packages. Add geometry under `packages/ui/src/components/icons/` and consume it by semantic name through `Icon` / `resolveIcon` (React) or `createIconSvg` (imperative DOM). Domain data carries semantic icon names only; raw icon SVG and markup helpers are banned.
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

**Workspace shell boundary (ADR-0139, amended by ADR-0147).** `features/workspace` is imperative and React/Zustand-free: its core, dnd and persistence modules build DOM, own layout geometry, drag hit-testing and the v4 snapshot, and emit lifecycle invalidation through an injected App-hub event sink. The React adapter — `LeafPortalHost` — lives in the app shell and mounts every leaf view into `leaf.contentEl` (`createPortal(<LeafView leaf={leaf} />, leaf.contentEl)`), so leaf views stay React and keep `@workspace/ui` adapters and shared providers. The shell never imports a feature component; it consults `app.views`.

🚫 `features/` never imports `shared/`, `app-shell/`, `routes/`. 🚫 `shared/` never imports `app-shell/` or `routes/`. 🚫 `packages/` never imports `apps/`. Cross-cutting pure utilities belong in `@workspace/ui` (`packages/ui/src/lib/`), never `shared/`.

**Budgets (smell signals, not hard limits):** cohesion, not line count. A file over budget with one responsibility stays whole; a file at budget that interleaves jobs splits. The numbers (4 hooks / 2 stores / 15 exports / 200-150-300 lines) and rationale live in [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § File budgets.

**Lazy leaf boundaries (startup TTI):** heavy runtimes never land in the root entry chunk. The oxlint `no-heavy-vendor-in-shell` rule covers `@excalidraw/*`, `mermaid`, `@xyflow/*`, and `katex` in shell/shared/routes; `@codemirror/*` is caught only by vite `assertCleanEntryPreload` (`apps/desktop/vite/plugins.ts`, wired in `vite.config.ts`; forbids entry-chunk preload of `codemirror-vendor`/`editor-controller` and the other heavy vendors) — violations fail `bun run build`. (1) UI components export no domain constants/tokens/regexes — a caller importing one would pull the heavy dep. (2) Cross-feature service hooks dynamically `await import(...)` heavy feature methods instead of statically importing the barrel.

**Machine-checked, not advice.** Machine-checked: rules in `.oxlintrc.json` + `oxlint-plugins/basalt-architecture.mjs` (33 enabled `basalt/*` rules, verified count); lint steps = `lint` script in root `package.json`. The imperative prompt stack stays React-free (`basalt/no-react-in-imperative-prompt`), icons across the codebase use semantic names with the React/DOM adapters (`basalt/no-adhoc-icon-dom`), and list windowing stays in `PromptList` over `@tanstack/virtual-core` (`basalt/no-adhoc-prompt-virtualizer`); `check-ui-contract` keeps the deleted React-node renderer, prompt glyph wrapper and custom virtualizer paths absent. `basalt/max-file-lines` is warn-level in `.oxlintrc.json`; the hard gate is the `check-file-budget.mjs` ledger.

**Implication:** never "fix" a violation silently. Route the import or name through the canonical surface the rule names. If a rule is wrong, update rule + `.oxlintrc.json` together; never bypass with an unreasoned disable. New architecture rules are added after a real violation exists (bug → rule), never speculatively.

**Barrels are pure.** Importing an `index.ts` or route entry executes nothing. `app-shell/contributions.ts` exposes only `runBootContributions()` (boot wiring: keybinding persistence, command contribution, base opener, benchmarks). `app-shell/registrations.ts` exports `registerBuiltinViews(register)`; `app-shell/appViews.ts::registerAppViews(app)` adapts it and is called by `AppRuntime` to register into `app.views`. There is no top-level `viewRegistry` singleton or side-effect registration import; adding a view means adding its descriptor in `registrations.ts`.

**Listeners are disposable.** Pick the primitive by what the key means:

| Situation | Use |
| --- | --- |
| App-level shortcut, or close-this-layer on Escape | `useKeybindingScope` (`@workspace/keybindings`) |
| Leaf-local keymap that ignores typing | `useEventListener` with an input-target guard |
| Any other DOM event in a component | `useEventListener` (`@workspace/utils`) |
| Imperative class or service | `DisposableStore#addEventListener` |
| Popover/menu/select/dialog dismissal | the `@workspace/ui` primitive (UI SDK owns Escape precedence) |
| Inline editing in one focused input | plain `onKeyDown` prop |

A hand-written `addEventListener`/`removeEventListener` pair is acceptable only when the listener must attach synchronously inside `pointerdown` (drag gestures). `{ once: true }` is exempt — the browser detaches it. The workspace gesture modules (`features/workspace/core|dnd`) attach frame-wide pointer and resize listeners per gesture inside one `DisposableStore`; they are the single ledger exemption for `no-unregistered-listeners`.

**`shared/` mirrors `features/`:** `actions/`, `app/` (the `App` hub), `agent/`, `benchmarks/`, `commands/`, `components/`, `file-dnd/`, `gestures/`, `hooks/`, `perf/`, `services/`, `session/`, `types/`. Only `index.ts` sits at the root. A file's folder answers "what kind of thing is this", not "which feature mentioned it first".

## 3. State Management

Decision tree: local UI state → `useState`; shared presentation state → Zustand; workspace geometry → the imperative `Workspace` tree; vault-derived data → pull-on-read through `app.vault` / `app.endpoints` and shared hooks on visible mount and on targeted `app.events` invalidation (ADR-0139/0140); heavy derived state → `useMemo` in the hook. Full ownership map: [`ARCHITECTURE.md`](./ARCHITECTURE.md).

- **`App` hub.** One headless object (`shared/app/`) owns events, transport/endpoint tables, vault client, document authority, working copies/view states, settings and plugins, and disposes through one `DisposableStore`. `workspace`, `keymap`, and `editorControllers` are optional attached slots; commands/keybindings live in `@workspace/commands`/`@workspace/keybindings`. It is a plain object, never a React context, and never broadcasts state. `app.metadata`/`app.commands`/`app.transport` do not exist.
- 🚫 Never create a store that mirrors `app.vault` / endpoint-derived facts, or another store's state (`editorSessionsStore` was deleted for this). A visible view reads on mount and after a targeted invalidation; a hidden or collapsed view reads nothing.
- One store per feature, not one per slice; per-leaf multi-instance views use `createStore` + a React Context holding the store ref (TkDodo pattern, e.g. `GraphLeafContext`). Store exports actions + selectors; components never call `set()`.
- Read with selectors: `useVaultTreeStore(s => s.treeNodes)`, never object destructuring.
- Vault-scoped caches clear or re-key on vault switch; `basalt.theme` in `localStorage` (`index.html` pre-paint bootstrap) is a disposable cache only, synced from `config.json`.
- 🚫 No sync-store-to-UI effect copying hook state into a store. Pass data through props or read the hook at a shared parent.

**Persistence:** Basalt has native transactional storage (`WorkspaceDb`, `VaultDb`).

- 🚫 Never use webview `localStorage`/`sessionStorage` for workspace state, preferences, pins, bookmarks, or layout. Chromium may wipe it, it does not travel with the vault, and it has no ACID guarantees. The only exception is the `basalt.theme` pre-paint cache.
- Vault-scoped state (tabs, panes, docks, tree expansion, pinned commands, recovery, vault settings, view states, tag records, onboarding, theme bundle) persists to `WorkspaceDb` (`.basalt/workspace.redb`) via `save_workspace_state` (ADR-0056 / ADR-0139, see [`ARCHITECTURE.md`](./ARCHITECTURE.md) §7 for the full table).
- Global app state (theme, known vaults, last vault, app-tier settings) persists to `app_data_dir()/config.json` (`config.json` is authoritative; `gpu-preference.json` is a mirrored boot copy).
- Vault-interoperable metadata persists as `.basalt/bookmarks.json` / `.obsidian/bookmarks.json` (when present) and `.basalt/hotkeys.json`; plugin files + per-plugin `data.json` live under `<vault>/.basalt/plugins/<id>/`. `.basalt/workspace.json` is migration input only.

## 4. Components

- **`packages/ui/`**: props in, DOM out. Internal state allowed (hover, open/close, animation); refs for measurement; handlers call prop callbacks. Never `invoke()`.
- **`features/` components**: thin — call hooks, pass data to primitives. 🚫 No `invoke()` inside a component; use a hook.
- **`app-shell/` components**: import only feature barrels, compose features, pass callbacks. Under 200 lines, no orchestration.
- 🚫 Named exports only across `packages/` and `apps/desktop/`; `export default` is forbidden for components and modules. Named exports keep symbol names stable and machine-searchable.

## 5. Styling

- 🚫 Colors come only from `--sat-*` tokens. Families: `--sat-surface-*`, `--sat-text-*`, `--sat-accent-*`, `--sat-layout-*`, `--sat-state-*`, `--sat-editor-*`. No palette classes, no hex, no `bg-[#…]`.
- 🚫 Tailwind is layout/spacing only (`flex`, `gap-2`, `p-4`, `grid`, `w-full`); colors go through tokens.
- The token contract (three layers, alias-never-copy, one meaning per name) is ADR-001.
- The imperative workspace shell obeys the same contract: `features/workspace/styles/` styles through `--sat-*` tokens and `sat-type-*` roles, and `core|dnd` never sets inline colors or pixel font sizes.

### shadcn-style primitives are mandatory

`Button`, `Input`, `Dialog`, `ScrollArea`, `Separator`, `Tooltip`, `ContextMenu`, etc. from `packages/ui/src/components/ui/` — shadcn-style wrappers on UI SDK (`@ui-sdk/*` stays inside `packages/ui/`). Command palette/prompt surfaces live in `packages/ui/src/components/command-palette/` and `prompt/`.

- 🚫 Never import `@ui-sdk/*` (or any direct `@radix-ui/*`) from `apps/` (except the agent bridge, ADR-0136) — vendor imports live only in `packages/ui/src/components/ui/` adapters (lint-enforced, ADR-0136); the `basalt-ui` skill is the seam map. If a wrapper is missing (e.g. `switch`, `slider`), add it to `packages/ui/src/components/ui/` first, then consume it.
- 🚫 Never hand-roll a dialog, modal, context menu, or dropdown where a primitive exists. Modal chrome means `Dialog`; context menus mean `ContextMenu` (the editor's document context menu is the one imperative-DOM exception, ADR-0136 amendment).
- 🚫 No `title=` tooltips on interactive controls — use `Tooltip` (ui-sdk needs no provider).
- ✅ Raw elements allowed: modal backdrop buttons (`aria-hidden`, `tabIndex={-1}`), the `SplitPane` sash, `<input type="date">`, hidden/color form fields, and editor chrome (`InlineTitle`, `ScrollContainer`, `StatusLine`).
- ✅ New primitives and features use shadcn from day one. Migration of hand-rolled UI is complete (ADR-001) and permanent.

The ui-sdk-import, raw-button, and raw-input bullets are lint errors (`no-ui-sdk-imports-in-apps`, `no-raw-button-in-apps`, `no-raw-input-in-apps`); the hand-rolled-dialog rule is structural. Disables name the exempt category (`-- Modal backdrop`, `-- SplitPane sash`, `-- Editor chrome`); a disable for a migratable site is itself a violation — delete the site.

### Typography is a role, not a size

Chrome type uses one class per role, carrying size and tracking. Prose uses `--sat-editor-*` roles. Neither a pixel size nor a tracking value belongs in a component (ADR-009).

- Roles: `sat-type-micro` (10px), `sat-type-label` (11px), `sat-type-compact` (12px), `sat-type-body` (13px), `sat-type-title` (15px), `sat-type-display` (20px); tracking follows size, small type gets air, large gets tightened.
- Sizes live in `packages/theme/tokens/base.json` → `type.*`; role classes in `packages/ui/src/styles/typography.css`.
- 🚫 No ad-hoc pixel sizes in components; stylesheet literals are checked by `check-tokens.mjs` (`packages/theme/tokens` owns the scale).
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



## 15. Doc Economy

`AGENTS.md` and `CONVENTIONS.md` load every session; `GLOSSARY.md` is read on demand and stays at the root (skills resolve it by that path). Everything else is lazy detail under `docs/conventions/` and `docs/adr/`.

- Cap: this file ≤ 24 KiB, `AGENTS.md` ≤ 16 KiB (`check-context-docs.mjs` in `bun run lint`).
- Only behavior-changing rules belong here; examples/rationale go to `docs/conventions/frontend.md`; domain terms to `GLOSSARY.md`.
- Critical rules stay near the top.

## 15a. Agent decision rules

Pointer only — canonical text: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § "T27 Agent Decision Rules"; reuse triage and ownership: [`ARCHITECTURE.md`](./ARCHITECTURE.md) §10; adapter agent-surface contract: basalt-ui SKILL § "Agent surface".
