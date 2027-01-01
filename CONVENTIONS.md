# Basalt Conventions — Frontend & Rust Backend

> Lazy doc: read it before touching renderer/`packages/` code (AGENTS.md §1).
> Every rule here binds agents and humans. 🚫 marks a hard error.
> Examples and rationale: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md).

---

## 0. Guiding Principles

- **Cross-platform.** Linux, macOS, Windows. Platform seams isolated in one module (e.g. `platform.rs`), never scattered.
- **Single-person project.** Obvious over clever; boring over novel; no indirection without payoff.
- **Modular.** One job per module, explicit imports, no dead code, no parallel implementations. If a change needs three files to explain itself, the design is wrong.
- **No legacy code.** Replacements delete the old implementation in the same change. The only compatibility code is persisted-data migration modules.
- **Doc economy + caps:** §15.

## 1. Naming & Layout

- All views (including Canvas and Drawing) implement native `BasaltView` in pure `.ts` modules/classes; zero `.tsx`/`.jsx` files remain in `apps/desktop/src/renderer/`. `features/drawing/excalidrawMount.ts` is the sole lazy leaf-local `React.createElement(Excalidraw)` adapter.
- Types live in `types.ts` (never `.types.ts`, `-types.ts`); folders are kebab-case, domain nouns (`vault/`, not `file-tree/`).
- **Feature contract (ADR-0150):** `runtime.ts` = boot-safe pure descriptor/activation/controllers (no React, heavy vendors, or import-time side effects); `index.ts` = lazy UI views/modals/factories only (no runtime re-exports); `types.ts` = type-only. Other layers import only these entries.
- Domain modules don't repeat the folder name (`frontmatter/widget.ts`); packages use `{concern}-{role}` (`table-source.ts`).
- A file is named after the one thing it exports:

| Kind | Name | Example |
| --- | --- | --- |
| Native view | `<Thing>View.ts` (`BasaltView`) | `FileExplorerView.ts` |
| Excalidraw mount adapter | `excalidrawMount.ts` (`React.createElement`, zero JSX) | `features/drawing/excalidrawMount.ts` |
| Feature runtime entry | `runtime.ts` | `features/search/runtime.ts` |
| Feature lazy UI entry | `index.ts` | `features/search/index.ts` |
| Service/controller | `camelCase.ts`, one job | `lib/treeIndex.ts` |
| Signal/state | `Signal` on host/vault service | `app.vault.treeVersion` |
| Commands | `lib/commands.ts` | `features/search/lib/commands.ts` |
| Test | beside its subject | `treeIndex.test.ts` |

- **Vocabulary is reserved.** The full lexicon is [`GLOSSARY.md`](./GLOSSARY.md). Lint enforces only `sidebar` → dock and noun `strip` → tab strip (`no-sidebar-vocabulary`, `no-strip-vocabulary`); the rest is guidance, not lint. One concept, one word: introduce no synonyms.
- `group`, `panel`, and `session` are not names for tab containers or editor state (guidance; see above).
- In Bases, use the qualified terms base file, base view, base leaf, base property, base result, and config patch; **view** alone means the registered surface (`view descriptor`) in any pane or sidedock.
- **Name states what it owns**, not where it sits: `useActiveNote` ✅, `useFocusedPaneStore` ❌.
- **Registered views are named `<Thing>View`** (`FileExplorerView`, `BacklinksView`, `TagsView`) and implement native `BasaltView`; the suffix belongs to views, not leaves.
- **Registry-first.** Every surface is one native-`BasaltView` `ViewDescriptor` from `@workspace/app-api` on `app.views`, registered explicitly from feature runtimes. All metadata (extensions, `navigation`, placement/dock/ribbon order, `defaultOpen`, icon, capabilities) lives on it; no shell component switches or duplicate lists, no unwired exports.
- **A dead concept is renamed everywhere immediately** — a retired idea must not survive in a name.
- **Commands:** `packages/commands/src/commands.json` is the single metadata/ID source, validated one-to-one without pre-filtering. Handlers use `commandDeclaration`/`defineCommand` via scoped `ContributionHost`. `BasaltHost` factory-creates `commands`/`keymap` on `AppHub` (no module singletons); `registerAction` is not for new features.
- **Icons:** geometry/names/DOM SVG live in pure `@workspace/icons`; `@workspace/ui/components/icons` re-exports pure helpers (ADR-0115/0150). 🚫 No third-party icon libraries or ad-hoc SVG.
- **Keybinding scopes:** push/pop isolated scopes on the host keymap around modals/overlays (never a global boolean); vault/plugin scopes clear on switch.
- **Feature layout:** `types.ts · runtime.ts · index.ts · lib/ · components/ · store/` (store only for genuine shared presentation state; signals/local state first). Pure logic in `lib/`; no runtime re-exports from lazy `index.ts`; delete dead legacy directories in the replacing change.

File map by folder: [`docs/conventions/file-org.md`](./docs/conventions/file-org.md).

## 2. Layer Architecture

- **Pure leaf packages** (`utils`, `theme`, `platform`, `commands`, `keybindings`, `icons`): React-free (`check-package-dependencies.mjs`, `check-pure-leaf-graph.mjs`). React entrypoints are deleted.
- **packages/app-api:** pure contracts + pure domain classes (`BasaltHost`/`VaultRuntime`/`AppHub` interfaces, `BasaltView`, `ViewDescriptor`, event map/contracts, `DocumentAuthority`, `ViewStateRegistry`, `EventBus`). 🚫 No React/JSX, UI/editor/views/commands/keybindings/features/app-shell imports. Clients stay in shared wiring behind interfaces.
- **packages/ui:** pure non-React UI primitives and DOM bindings; props in, DOM out; no runtime/IPC/business state/`electron`.
- **features/**: exposed via `types.ts`/`runtime.ts`/`index.ts`; no cross-feature imports except type-only `types.ts`; vault services register reset/disposal with `VaultRuntime`; no module mutable state.
- **shared/**: cross-feature imperative wiring behind `app-api`; no React in runtime layers.
- **app-shell/**: `main.ts`, `BasaltHost`/`VaultRuntime` wiring, imperative chrome, explicit registrations. **No router.**

Downward only, no exception: `packages/` → `features/` → `shared/` → `app-shell/`.

**Workspace boundary (ADR-0139/0147, amended 0149–0152).** `features/workspace` is imperative React/Zustand-free DOM geometry + v5 snapshot, emitting lifecycle invalidation through the hub event sink. `ViewHost` mounts native `BasaltView` on stable `leaf.contentEl`; reparenting moves DOM without remounting. `vendorEscapeRoot.tsx`, `LeafPortalHost`, and `LegacyViewBridge` are deleted. Shell consults `app.views`, never feature components.

🚫 `features/` no `shared/`/`app-shell/`; 🚫 `shared/` no `app-shell/`; 🚫 `packages/` no `apps/`. Pure utilities live in `@workspace/utils`/`@workspace/icons`/`@workspace/ui` (`packages/ui/src/lib/`), never `shared/`.

**Budgets (smell signals, not hard limits):** cohesion, not line count. A file over budget with one responsibility stays whole; a file at budget that interleaves jobs splits. The numbers (4 hooks / 2 stores / 15 exports / 200-150-300 lines) and rationale live in [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § File budgets.

**Lazy leaf boundaries (startup TTI):** heavy runtimes/React never enter eager chunks. The two-entrypoint contract + pure leaf entries remove deep-import hacks; the production build (`assertCleanEntryPreload` in `apps/desktop/vite/plugins.ts` via `findEagerClosureViolations` in `chunkGraph.ts`, plus `chunks.test.ts`) asserts zero `react`/`react-dom`/`scheduler`/`@ui-sdk/react` module IDs and zero React/Zustand/heavy vendor chunk prefixes across the entire entry static closure. Pure `@ui-sdk/core` lives in `ui-sdk-core`. Only quarantined lazy vendor chunks may contain React. No boot preview prefetch; pure entries export no heavy/React coupling; lazy UI entries re-export no runtime symbols.

**Machine-checked, not advice.** Rules live in `.oxlintrc.json` + `oxlint-plugins/basalt-architecture.mjs` and run in `bun run lint` alongside `check-pure-leaf-graph.mjs` (pure-leaf zero-React graph), `check-feature-entrypoints.mjs` (two-entrypoint feature contract), `check-suppressions.mjs` (shrink-only ledger + runtime-layer file-level disable ban), `check-rust-write-lane.mjs` (raw `std::fs` note mutation ban), `check-settings-contract.mjs` (generated schema integrity + conditional Rust clean-diff), and `check:app-api-deps`. `check:settings-schema` and `check:settings-migration` run Rust clean-diff and no-loss migration tests in `check:types`/`check:release`. Imperative prompt stack stays React-free (`basalt/no-react-in-imperative-prompt`); icons use semantic names (`basalt/no-adhoc-icon-dom`); prompt list windowing stays over `@tanstack/virtual-core` (`basalt/no-adhoc-prompt-virtualizer`); `check-ui-contract` blocks deleted renderer/prompt/virtualizer paths (including `vendorEscapeRoot.tsx`), `.tsx`/`.jsx` under `packages/ui/src` and `apps/desktop/src/renderer/`, and React imports outside `features/drawing/excalidrawMount.ts`; `basalt/no-adhoc-font-size` is wired in `.oxlintrc.json`. `basalt/max-file-lines` is warn-level; the hard gate is the `check-file-budget.mjs` ledger.

**Implication:** never "fix" a violation silently. Route the import or name through the canonical surface the rule names. If a rule is wrong, update rule + `.oxlintrc.json` together; never bypass with an unreasoned disable. New architecture rules are added after a real violation exists (bug → rule), never speculatively.

**Barrels are pure.** Importing any `index.ts` executes nothing. Feature runtimes declare explicit descriptors/activation; `BasaltHost` registers them explicitly; views register from runtime descriptors into `app.views`. No top-level `viewRegistry` singleton, side-effect registration import, or `runBootContributions` barrel.

**Listeners are disposable.** Pick the primitive by what the key means:

| Situation | Use |
| --- | --- |
| App-level shortcut, or close-this-layer on Escape | host `keymap.pushScope(...)` |
| Leaf-local keymap that ignores typing | native keydown guard or `useEventListener` with input-target guard |
| Any other DOM event in a native view/component | the view's `ctx.disposables.addEventListener(...)` |
| Imperative class or service | `DisposableStore#addEventListener` |
| Popover/menu/select/dialog dismissal | the `@workspace/ui` primitive (UI SDK owns Escape precedence) |
| Inline editing in one focused input | plain `onKeyDown` prop |

A hand-written `addEventListener`/`removeEventListener` pair is acceptable only when the listener must attach synchronously inside `pointerdown` (drag gestures). `{ once: true }` is exempt — the browser detaches it. The workspace gesture modules (`features/workspace/core|dnd`) attach frame-wide pointer and resize listeners per gesture inside one `DisposableStore`; they are the single ledger exemption for `no-unregistered-listeners`.

**`shared/` mirrors `features/`:** `actions/`, `app/` (imperative host/vault wiring behind `@workspace/app-api`), `agent/`, `benchmarks/`, `commands/`, `components/`, `file-dnd/`, `gestures/`, `hooks/`, `perf/`, `services/`, `session/`, `types/`. Only `index.ts` sits at the root. A file's folder answers "what kind of thing is this", not "which feature mentioned it first". No React or module-level mutable singleton lives in runtime layers.

## 3. State Management

Decision tree: local UI state → view-local state; shared presentation state → host/vault controller with `ReadonlySignal<T>`; workspace geometry → imperative `Workspace` tree; vault-derived data → pull-on-read through `app.vault`/`app.endpoints` and shared visible-mount hooks + targeted `app.events` invalidation (ADR-0139/0140/0151). Full ownership map: [`ARCHITECTURE.md`](./ARCHITECTURE.md).

- **Two lifetimes (ADR-0149).** `BasaltHost` (app) owns transport/endpoints, `app.events`, settings app+overlay, command/keymap factories, appearance/zoom/chrome, overlays/notices/recovery, clipboard/DnD, WASM, `HostDevBridge`, single React escape root. `VaultRuntime`/`AppHub` (vault) owns vault/tree, `DocumentAuthority`, `ViewStateRegistry`, workspace/drag/persistence, views/`ViewHost`, plugins, search, graph, recents, bookmarks, tags, notices routing, bounded presentation caches. No module mutable state outside host/vault; no second bus/service locator.
- **Signals (ADR-0151).** One `Signal`/`computed`/`effect`/`untrack`/`batch` in `@workspace/utils`; DOM bindings in `@workspace/ui`; continuous state via `ReadonlySignal`, discrete notifications on `app.events`; local view state stays local. 🚫 Zustand retired — no stores, mirror state, or sync effects.
- 🚫 Never mirror `app.vault`/endpoint-derived facts or another service's state. Visible views read on mount + targeted invalidation; hidden views read nothing. Vault services register reset/disposal with `VaultRuntime` (no wiring deep-imports); only bounded view-local presentation state survives, reusable caches live in Rust. Vault switch replaces settings overlay, clears context keys/overlay/recovery state, disposes old runtime; host listeners survive.
- 🚫 No webview `localStorage`/`sessionStorage` for workspace/preferences/pins/bookmarks/layout/vault data — only disposable pre-paint mirrors (`basalt.theme`, `cached_splash_rgb`) synced from config.

**Persistence (ADR-0152):**

- Vault-scoped state (workspace snapshot v5 + recovery, `vault_settings`, bookmarks, file/folder view state, snippets, `tag_records`, named workspaces, onboarding, theme bundle) persists in redb `WorkspaceDb` (`.basalt/workspace.redb`). `WorkspaceDb` is canonical; no JSON dual-write.
- Legacy vault JSON is compatibility import/export only; legacy bookmark JSON is read once when the redb table is empty and left untouched (no writeback). `.basalt/workspace.json` is migration input only. All legacy migrations live in explicit modules.
- Global app state (theme, known vaults, last vault, app-tier settings) persists to `app_data_dir()/config.json`; `gpu-preference.json` is a mirrored boot copy. Settings keys/scopes/defaults come only from the Rust-generated schema; scope migration is explicit/lossless; `set` is optimistic with rollback.
- Plugin files + per-plugin `data.json` live under `<vault>/.basalt/plugins/<id>/`; plugin WIT/API and storage remain unchanged.

## 4. Components & native views

- **`packages/ui/`**: props in, DOM out; internal state/refs allowed; never `invoke()`. Native controls in `vanilla-primitive/`; no React adapters.
- **`BasaltView`**: implement `mount`/`updateState`/`onShow`/`onHide`/`getViewState`/`dispose`; mount once per stable leaf, lazy first-visible, never remount on move/hide; clean up through `ctx.disposables`.
- **`features/`**: logic in pure `runtime.ts`/controllers, UI in lazy `index.ts`; 🚫 no `invoke()` in a view/component — use injected `ctx.app` tools/runtime services.
- **`app-shell/`**: `main.ts`, host/vault wiring, imperative chrome, explicit registrations; no component switches/router/React runtime layer.
- 🚫 Named exports only across `packages/` and `apps/desktop/` (`export default` forbidden).

## 5. Styling

- 🚫 Colors come only from `--sat-*` tokens. Families: `--sat-surface-*`, `--sat-text-*`, `--sat-accent-*`, `--sat-layout-*`, `--sat-state-*`, `--sat-editor-*`. No palette classes, no hex, no `bg-[#…]`.
- 🚫 Tailwind is layout/spacing only (`flex`, `gap-2`, `p-4`, `grid`, `w-full`); colors go through tokens.
- The token contract (three layers, alias-never-copy, one meaning per name) is ADR-001.
- The imperative workspace shell obeys the same contract: `features/workspace/styles/` styles through `--sat-*` tokens and `sat-type-*` roles, and `core|dnd` never sets inline colors or pixel font sizes.

### UI primitives are mandatory (vanilla first)

Native controls come from `packages/ui/src/components/ui/vanilla-primitive/` over `@ui-sdk/core` (one isolated adapter owns all private renderer calls; every adapter has `.agent.test.ts` parity). Command palette/prompt surfaces live in `packages/ui/src/components/command-palette/` and `prompt/`.

- 🚫 Never import `@ui-sdk/*` (or `@radix-ui/*`) from `apps/` except agent bridge `@ui-sdk/core/agent`; vendor imports live only in `packages/ui/src/components/ui/` adapters (ADR-0136/0151; `basalt-ui` skill is the seam map). Missing primitive? Add to `vanilla-primitive/` first.
- 🚫 Never hand-roll dialogs/menus/dropdowns where a primitive exists; native overlays use vanilla dialog/`OverlayHost`; quarantined vendor islands use their own vendored HTML with documented coverage limits; no `title=` tooltips.
- ✅ Raw elements allowed: modal backdrop buttons (`aria-hidden`, `tabIndex={-1}`), `SplitPane` sash, `<input type="date">`, hidden/color fields, editor chrome. Every interactive first-party control mounts via a vanilla/agent descriptor adapter or documented workspace helper; vendor-island controls are plain vendored HTML with documented coverage limits (ADR-0151).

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
- Virtualize lists over ~100 items with `@tanstack/virtual-core` and the DOM bindings in `@workspace/ui`. 🚫 Never mount popup/menu/dialog/tooltip per row outside documented virtualization bounds.
- At most one tooltip per row for hidden info (full path/truncated name); no `title=` tooltips; disable during inline edit.
- 🚫 Never loop `invoke()` when one batched call works; use generated endpoint tables; all note writes go through `DocumentAuthority`/write lane.
- Lazy non-critical views via feature lazy entry/`ViewHost`; no React/heavy vendor in eager chunks; no boot preview prefetch.
- Rust analytical queries reject <3-char stopwords and bound scans (`take(100)`, Rayon `par_iter()`).
- Note switching is memory-to-memory: never synchronously await writes/Tantivy/redb; `DocumentAuthority` owns dirty state and flushes via single-flight CAS saves.
- Signals: one pure implementation in `@workspace/utils` (fixed API + UI DOM bindings). No alternate reactive framework/duplicate `Signal`.
- Performance claims require packaged ≥25k evidence (TTI, typing, tab switch, tree decode/memory, IPC, heap); dev/small-vault numbers are not evidence.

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

`AGENTS.md` and `ARCHITECTURE.md` load every session; `CONVENTIONS.md` is a lazy doc read before touching renderer/`packages/` code; `GLOSSARY.md` is read on demand and stays at the root (skills resolve it by that path). Everything else is lazy detail under `docs/conventions/`, `docs/architecture/`, and `docs/adr/`.

- Cap: this file ≤ 24 KiB, `AGENTS.md` ≤ 16 KiB, `AGENTS.md` + `ARCHITECTURE.md` ≤ 32 KiB combined (`check-context-docs.mjs` in `bun run lint`).
- Only behavior-changing rules belong here; examples/rationale go to `docs/conventions/frontend.md`; domain terms to `GLOSSARY.md`.
- Critical rules stay near the top.

## 15a. Agent decision rules

Pointer only — canonical text: [`docs/conventions/frontend.md`](./docs/conventions/frontend.md) § "T27 Agent Decision Rules"; reuse triage and ownership: [`ARCHITECTURE.md`](./ARCHITECTURE.md) §10; adapter agent-surface contract: basalt-ui SKILL § "Agent surface".
