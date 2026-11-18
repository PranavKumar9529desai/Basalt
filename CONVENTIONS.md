# Basalt Conventions — Frontend & Rust Backend

> Mandatory for ALL AI agents and human contributors.
> These replace and supersede outdated ADRs where they conflict.
> Rationale is captured inline — no separate docs needed.

---

## 0. Guiding Principles

- **Truly cross-platform.** Basalt ships on Linux, macOS, and Windows. No
  platform-specific shortcuts in shared code: paths, shelling out, windowing,
  and IPC must behave on all three. Platform differences are isolated in one
  obvious seam (e.g. `platform.rs`), never scattered through features.
- **Single-person project.** Optimize for one maintainer reading the code
  six months later: obvious over clever, boring over novel, no indirection
  without a payoff.
- **Clean, maintainable, modular.** Small cohesive modules with one job,
  explicit imports, no dead code, no parallel implementations of the same
  idea. If a change needs three files to explain itself, the design is wrong.
- **No legacy code.** Basalt is a single-user project in active development;
  there is no backward-compatibility surface. When a thing is replaced, delete
  the old implementation in the same change — files, exports, CSS, tests,
  aliases, adapters. Never keep a "legacy" path or name anything "legacy".
  Persisted-data migrations are the only allowed compatibility code.

---

## 1. File & Folder Naming

### 1.1 React components → PascalCase

Every component file is named after its exported component:

```
✅ EditorComponent.tsx        exports EditorComponent
❌ editor-component.tsx       kebab-case
❌ editorComponent.tsx        camelCase
```

### 1.2 Hooks → camelCase `use` prefix

```
✅ useEditor.ts
✅ useVaultTree.ts
❌ use-editor.ts
❌ EditorHook.ts
```

### 1.3 Types → PascalCase, no `.types.ts`

Types live in `types.ts` within the feature folder. Do not use `.types.ts` suffix.

```
features/tabs/types.ts        ✅
features/tabs/tabs.types.ts   ❌
features/tabs/tab-types.ts    ❌
```

### 1.4 Folders → kebab-case for multi-word, single word otherwise

```
features/
├── editor/               ✅ single word
├── file-tree/            ❌ use vault/ (the feature is vault, not file-tree)
└── app-shell/            ✅ kebab-case for multi-word
```

Exception: UI component groups in `packages/ui/src/components/` use the same name as their primary export (usually singular kebab-case).

### 1.5 Index files → `index.ts` or `.tsx`

Every feature folder MUST have an `index.ts` (or `.tsx`) that re-exports its public API. Never import from deep paths outside the owning feature.

```
features/tabs/index.ts  ✅ re-exports useTabs, WorkspaceTabs, types
features/tabs/hooks/useTabs.ts  ← internal, not imported cross-feature
```

### 1.6 Vocabulary — the workbench lexicon

One concept = one word. These terms are reserved; do not introduce synonyms
("strip", "bar", "group", "session") for concepts that already have a name.

| Term                     | Means                                                                                        | Canonical examples                                  |
| ------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **workspace**            | The top-level desktop container governing the outer grid                                     | `Workspace`                                         |
| **split**                | A container dividing screen space along an axis using sashes (ADR-087)                       | `WorkspaceSplit`                                    |
| **tabs**                 | The canonical tab container pane (ADR-087)                                                   | `WorkspaceTabs`                                     |
| **leaf**                 | The view host component rendering LeafHeader and active view (ADR-087)                       | `WorkspaceLeaf`, `leafRegistry`                     |
| **view**                 | A side-dock panel (ADR-011 / VS Code sense)                                                  | `viewRegistry`, `FileExplorerView`, `BacklinksView` |
| **tab**                  | An open item in the tab strip                                                                | `TabModel`, `useTabsStore`                          |
| **pane**                 | A tab container in the split-layout tree (`WorkspaceTabs`, ADR-087)                          | `WorkspaceTabs`, `PaneId`                           |
| **ribbon**               | Far-left quick-access bar                                                                    | `Ribbon`, `RibbonItem`                              |
| **dock**                 | Collapsible side panel host                                                                  | `SideDock`                                          |
| **header band**          | The 40px top row of one region, owned by that region                                         | `TabsBar`, `DockGroupStrip`                         |
| **active note**          | The note open in the focused tab                                                             | `useActiveNoteStore`                                |
| **benchmark entry**      | A measurable leaf surface registered for the bench kernel                                    | `registerBenchmark({ id: "graph", … })`             |
| **surface**              | A leaf surface the bench kernel measures (modal/view/note/direct)                            | `SurfaceSpec`, `SurfaceKind`                        |
| **spec**                 | A surface's declarative benchmark definition                                                 | `searchBenchSpec`, `graphBenchSpec`                 |
| **driver**               | The kernel's execution of one entry (rep pacing, gating, cleanup)                            | `runSurface`, `runEntry`                            |
| **kind**                 | Surface restoration class (modal/view/note/direct)                                           | `kind: "view"` in a registration                    |
| **tier**                 | One fixture scale a surface runs (one run each)                                              | `tiers: [{ id: "vault", … }]`                       |
| **fixture**              | The input a tier builds (real vault, synthetic doc, direct fn)                               | `build: async () => ({ size: 2000 })`               |
| **phase**                | One measured step of a spec (mount + interactions)                                           | `{ id: "drag", run(ctx) }`                          |
| **mount phase**          | The spec's first phase: open the leaf, resolve when interactive                              | `{ kind: "mount", id: "open-cold" }`                |
| **rep**                  | One measured iteration of a phase (warmup + reps per phase)                                  | `reps?: number`, `ctx.i` parity                     |
| **step**                 | One kernel-measured commit/paint (sync or async)                                             | `step(fn)`, `stepAsync(fn)`                         |
| **stat row**             | Per-phase statistics (n, commitP50/mean/p50/p95/max)                                         | `StatRow`, `formatBenchmarkReport`                  |
| **plugin**               | A WASM component in `.basalt/plugins/<id>/` (ADR-046)                                        | `.basalt/plugins/pomodoro/`, `PluginId`             |
| **plugin host**          | The deep Rust module managing discovery & sandbox lifecycle                                  | `PluginHost::boot()`, `PluginHost`                  |
| **WIT world**            | Versioned typed contract defining guest imports & exports                                    | `basalt:plugin@0.2.0`, `plugin.wit`                 |
| **capability**           | Manifest-declared permission token enforced at the host seam                                 | `"vault:read"`, `"editor:cm6"`, `"net:http"`        |
| **guest SDK**            | Crate exporting WIT-generated bindings + author helpers                                      | `basalt-plugin-sdk`, `generate_plugin!`             |
| **plugin port**          | Host-side Rust trait seam decoupling host from app                                           | `VaultPort`, `StoragePort`, `NetPort`               |
| **plugin adapter**       | App-side concrete implementation of a plugin port                                            | `AppVaultPort`, `AppStoragePort`                    |
| **CM6 extension bridge** | Webview-side reconstruction of declarative JSON specs into CM6 extensions                    | `register_extension`, mode compartment              |
| **VaultDb**              | Embedded transactional ACID key-value cache engine (`redb`, ADR-052)                         | `VaultDb`, `open_or_create`, `batch_upsert_notes`   |
| **BTRE**                 | Compact binary flat tree format for instant webview hydration (ADR-038)                      | `encode_flat_tree_binary`, `decodeBinaryTree`       |
| **vault change batch**   | Coalesced post-commit notification carrying changed paths and relevance flags (ADR-107)      | `VaultChangeBatch`, `vault://batch-file-changed`    |
| **revision**             | Absolute, monotonic per-session batch counter used for the renderer's lossy-event pull check | `get_vault_revision`, `VaultChangeBatch.revision`   |
| **change publisher**     | Host-side single ingress that coalesces `Vault` sink + watcher changes into one batch        | `ChangePublisher`, `record_app`                     |
| **derived read**         | Vault state a view re-derives from the owner, never a private snapshot                       | `VaultChangeBatch` fan-out, `TagsView`              |

Rules for every new component, hook, store, and file:

1. **Name states what it owns**, not where it sits or how it's consumed.
   `useActiveNoteStore` ✅ — `useFocusedPaneStore` ❌ (there was no pane in it).
2. **Registry-first**: new dock panels = `viewRegistry` entries, new tab
   content = `leafRegistry` entries (both in `app-shell/registrations.ts`).
   Never a component switch in the shell. Chrome capabilities (`canRename`,
   `canToggleMode`) live as boolean flags on `LeafDescriptor` in
   `registrations.ts` — never an `if (leaf.type === ...)` switch in the shell.
3. **No unwired exports**: exported means imported. Anything else is dead
   code — delete it (§6).
4. **When a concept dies, rename its leftovers immediately** — a retired
   idea must not survive inside a name (`SidebarPanel` → `DockPanel`).
5. **ADR references are footnotes, not explanations** (§8.3).
6. **Command registry source of truth**: `packages/commands/src/commands.json` is
   the single source of truth for command IDs, titles, categories, and icons. Any
   user-triggerable action targetable by keybindings or the palette must be declared
   there as a first-class command; ad-hoc actions (`registerAction`) are deprecated
   (ADR-089).
7. **Hierarchical keybinding scopes**: Modals, overlays, and command palettes must
   trap keys (such as `Escape`) and prevent background shortcut leaks by pushing an
   isolated scope (`keybindingService.pushScope(undefined, "MyModal", true)`), popped
   on unmount. Never mutate flat global boolean flags to isolate dialogs (ADR-089).

### 1.7 Domain-foldered modules → file names don't repeat the folder

When a domain earns its own folder, filenames don't repeat the folder name:

```
frontmatter/widget.ts            ✅
frontmatter/frontmatter-widget.ts ❌ redundant
```

Package modules follow a `{concern}-{role}` pattern (`table-source.ts`,
`table-mutations.ts`, `table-render.ts`); each block widget ships its theme as
`*-theme.ts` (`frontmatter-theme.ts`, `math-theme.ts`, `mermaid-theme.ts`).
Cross the §2.4 module budget and split by role — never by growing the folder.

### 1.8 Standard Feature Layout

Every feature directory in `apps/desktop/src/renderer/features/<name>/` follows the canonical structure:

```
features/<name>/
├── index.ts          ← Barrel: the ONLY public import surface for other layers
├── types.ts          ← Domain types and interfaces
├── lib/              ← Pure functions, math/algorithms, and lib/commands.ts
├── store/            ← Zustand store slice(s) (or store.ts if single file)
├── hooks/            ← Feature-specific React hooks
└── components/       ← React components (PascalCase.tsx, named exports only)
```

Rules:

- **Feature commands** live in `features/<name>/lib/commands.ts`. Do not place command files at the feature root.
- **Context definitions** that are not UI components live in `lib/` (e.g. `lib/CanvasContext.ts`), not inside `components/`.
- **Pure logic** (parsers, geometry, filters) lives in `lib/`, never inside `components/` or `hooks/`.
- **Zustand stores live in `store/`** — `store/index.ts` when a feature has several, or a bare `store.ts` only when it has exactly one and no other store will ever be added.

**File naming.** A file is named after the one thing it exports:

| File kind             | Convention                                          | Example                           |
| --------------------- | --------------------------------------------------- | --------------------------------- |
| Component             | `PascalCase.tsx`                                    | `FileExplorer.tsx`                |
| Hook                  | `useThing.ts` exporting `useThing`                  | `useVaultTree.ts`                 |
| Store module          | `store.ts` / `store/index.ts` exporting `useXStore` | `store/index.ts`                  |
| Command registrations | `lib/commands.ts` exporting `registerXCommands()`   | `features/search/lib/commands.ts` |
| Pure helper           | `camelCase.ts`, one job                             | `lib/treeIndex.ts`                |
| Type-only module      | `types.ts`                                          | `features/vault/types.ts`         |
| Test                  | beside its subject, same name + `.test`             | `useVaultTree.test.ts`            |

Never name a file for a hook and export something else (`useWorkspaceToggleStore.ts` exporting `useWorkspaceToggle` was the violation): the importer cannot tell what it is getting, and the file drifts from its name.

---

## 2. Layer Architecture

```
packages/ui/              ← Primitives: props in, DOM out.
                           🚫 No host runtime, no business state

apps/desktop/src/renderer/features/  ← Business logic: hooks, stores, IPC calls.
                           🚫 No cross-feature imports (exception: types)

apps/desktop/src/renderer/shared/    ← Cross-feature orchestration.
                           Imports from 2+ features. NOT in either feature.

apps/desktop/src/renderer/app-shell/ ← Thin glue: wires features into layout.
                           ✅ Only renders chrome + mounts providers
```

### 2.1 The Litmus Test

> "Can this render in an empty `index.html` with zero backend?"

- **Yes** → `packages/ui/`
- **No, it needs host IPC/state** → `apps/desktop/src/renderer/features/`
- **No, it wires 2+ features** → `apps/desktop/src/renderer/shared/`
- **It's layout/chrome** → `apps/desktop/src/renderer/app-shell/`

### 2.2 Cross-Feature Import Rule

A feature MUST NOT import from another feature's deep path.

```
// ❌ WRONG — vault feature importing from editor feature
// features/vault/hooks/useX.ts
import { useEditor } from "../../editor/hooks/useEditor";

// ✅ CORRECT — vault re-exports what shell needs
// features/vault/index.ts
export { useVaultTree } from "./hooks/useVaultTree";

// ✅ CORRECT — shared wires features together
// shared/useWorkspace.ts
import { useVaultController } from "../features/vault";
import { useTabsStore } from "../features/tabs";
```

Exception: a feature may import **types only** from another feature's `types.ts`, but never re-export them.

### 2.3 Shared Layer Rule

`shared/` owns ALL cross-feature orchestration. If a module imports from 2+ features, it lives in `shared/` — not in either feature, not in `app-shell/`.

```
// ❌ WRONG — orchestration in a feature
// features/tabs/commands.ts
import { useActiveNoteStore } from "../editor";  // cross-feature!

// ✅ CORRECT — orchestration in shared
// shared/paneCommands.ts
import { useActiveNoteStore } from "../features/editor";
import { useTabsStore } from "../features/tabs";
```

Exception: a feature may import **types only** from another feature's `types.ts`, but never re-export them.

### 2.4 File Count Budget per Feature

| Aspect                   | Max | Why                                                               |
| ------------------------ | --- | ----------------------------------------------------------------- |
| Hooks per feature        | 4   | More means too many tiny abstractions                             |
| Store slices per feature | 2   | Core + persistence. Not 5 files                                   |
| Barrel exports per index | 15  | Beyond that, the feature is too broad                             |
| Lines per component      | 200 | Beyond that, extract sub-components                               |
| Lines per hook           | 150 | Beyond that, split concerns                                       |
| Lines per package module | 300 | Beyond that, split by role (`table-widget` → `-render`/`-chrome`) |

**These are smell signals, not hard limits.** A file over budget with ONE
responsibility, read top-to-bottom (a dense buffer manager, a wire-type
module) stays whole — splitting it adds seams without clarity. A file at
budget that interleaves N responsibilities (state + policy + verbs, or N
copy-paste callbacks) splits. The test is cohesion, not line count: does size
track growing complexity in one place (keep), or mixed jobs (split)?

### 2.5 Downward-Only Layer Direction

Layer dependencies flow strictly downward without exception:

```
packages/          (Primitives, UI widgets, registries, pure utilities)
    ↑
features/          (Domain logic, feature stores, hooks, UI)
    ↑
shared/            (Cross-feature orchestration, multi-store commands)
    ↑
app-shell/         (Layout composition, view/leaf registrations, providers)
    ↑
routes/            (TanStack Router routes)
```

- 🚫 `features/` MUST NEVER import from `shared/`, `app-shell/`, or `routes/`.
- 🚫 `shared/` MUST NEVER import from `app-shell/` or `routes/`.
- 🚫 `packages/` MUST NEVER import from `apps/` (no host API, no Zustand stores, no app-level logic).
- Pure utilities that cut across features or packages belong in `@workspace/ui` (`packages/ui/src/lib/`), NEVER in `shared/`.

#### Lazy Leaf Boundaries & Pure Constants (Startup TTI Protection)

Heavy leaf runtime engines (`@excalidraw/excalidraw`, `mermaid`, `@codemirror/*`, `@xyflow/*`, `katex`) must **never** leak into the root entry chunk's `<link rel="modulepreload">`:

1. **Pure Constants**: UI components must never export domain constants, tokens, or regexes. A leaf wrapper importing heavy dependencies will pull them into any caller importing the constant. Keep constants in standalone `constants.ts` or `types.ts`.
2. **Lazy Service Gateways**: Cross-feature or shared service hooks (e.g. `shared/useLeafServices.ts`) must dynamically import heavy feature methods via `await import(...)` inside the callback, rather than statically importing from the feature barrel.
3. **Build-Time Entry Preload Gate**: Vite enforces this via `assert-clean-entry-preload` in `vite.config.ts`, failing `bun run build` if any forbidden heavy vendor lands in entry chunk imports.

### 2.6 Enforcement — architecture rules are machine-checked

The rules in §2 are not prose advice: violations fail `bun run lint` (oxlint,
`.oxlintrc.json`, rules implemented in `oxlint-plugins/basalt-architecture.mjs`).
An agent that drifts from the structure gets a hard error at lint time, not a
code-review comment. This is deliberate — the structure is load-bearing for
future agents, so it is enforced, not recommended.

| Rule                                                   | What it catches                                                                                                                                        | When it fires                                                                                                                                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `basalt/no-cross-feature-imports`                      | `features/A` importing `features/B` internals                                                                                                          | In any `features/<name>/` file whose relative import resolves into another feature (type-only `types.ts` exempt)                                                                                                                     |
| `basalt/no-upward-layer-imports`                       | `features/` importing `shared/`, `app-shell/`, `routes/`                                                                                               | In any `features/<name>/` file whose relative import resolves upward                                                                                                                                                                 |
| `basalt/no-deep-feature-imports`                       | Consumers outside a feature importing its internals (`hooks/`, `lib/`, `components/`, `store/`, …) instead of its barrel                               | In any file outside `features/` whose relative import resolves into `features/<name>/<internal>/` (type-only `types.ts` exempt)                                                                                                      |
| `basalt/packages-no-host-imports`                      | `packages/*` importing `electron`                                                                                                                      | In any `packages/` file with an `electron` import                                                                                                                                                                                    |
| `basalt/no-base-ui-imports-in-apps`                    | Direct `@base-ui/react/*` in the app                                                                                                                   | In `apps/desktop/src/renderer/`                                                                                                                                                                                                      |
| `basalt/no-raw-button-in-apps`                         | Raw `<button>` where shadcn `Button` is required                                                                                                       | In `apps/desktop/src/renderer/` (inline-disable comments for the documented exempt chrome)                                                                                                                                           |
| `basalt/no-sidebar-vocabulary` / `no-strip-vocabulary` | Off-lexicon identifiers (§1.6)                                                                                                                         | Any identifier matching the banned patterns, minus data-compat exemptions                                                                                                                                                            |
| `basalt/no-heavy-vendor-in-shell`                      | Static imports of heavy vendor runtimes (`@excalidraw/*`, `mermaid`, `@xyflow/*`, `katex`) in shell/shared/routes                                      | In `apps/desktop/src/renderer/shared/`, `app-shell/`, `routes/` (dynamic `import()` and `import type` exempt)                                                                                                                        |
| `basalt/no-adhoc-path-parsing`                         | Manual path parsing — `.split("/").pop()`, `.lastIndexOf("/")`, leaf-extension checks (`.endsWith(".md")`), suffix stripping (`.replace(/\.md$/, "")`) | In `apps/desktop/src/renderer/**` and `packages/**` (use `basename`, `dirname`, `stemOf`, `basenameWithoutMd`, `pathWithoutExt`, `is<Kind>Path` from `@workspace/utils`; `packages/utils/src/paths.ts` is the exempt implementation) |
| `basalt/no-adhoc-link-resolution`                      | Appending/stripping a document suffix in TypeScript (`+ ".md"`, `` `${x}.excalidraw` ``)                                                               | In `apps/desktop/src/renderer/` — link identity is `basalt_types::link_key`; resolve through `VaultTreeIndex.findLinkTarget` / `ws.findLinkTarget`                                                                                   |

| `basalt/no-side-effects-in-barrels` | Bare `import "./x"` in an `index.ts` or a `routes/` entry | In `apps/desktop/src/renderer/**` (CSS and `*.contribution.ts` targets exempt) |
| `basalt/no-getstate-in-getter` | A getter calling `store.getState()` (untracked read during render) | In `apps/desktop/src/renderer/**` |
| `basalt/no-getstate-in-memo` | `getState()` in a `useMemo` factory body (nested callbacks exempt) | In `apps/desktop/src/renderer/**`. **`useCallback` is deliberately exempt** — that is the recommended pattern |
| `basalt/no-unregistered-listeners` | A file that adds more `window`/`document` listeners than it removes (a leak) | In `apps/desktop/src/renderer/**` |
| `basalt/no-adhoc-markdown-renderer` | A new `innerHTML =` markdown sink in `packages/editor/src` outside the reviewed allowlist — inline markdown must go through `markdown/`, blocks through a block widget | In `packages/editor/src/**`; allowlist lives in the rule with per-entry reasons |
| `basalt/no-vertical-margin-in-editor-theme` | A vertical CSS margin in a CodeMirror theme (`margin`, `marginTop`, `marginBottom`, `marginBlock*`) — CM6's HeightMap measures border boxes and ignores margins, so clicks land one line low and arrow keys skip lines | In `packages/**` and `apps/desktop/src/renderer/**` `EditorView.theme`/`baseTheme` objects; inner-element margins need an allowlist entry with a reason |
| `basalt/max-file-lines` | Non-test renderer file over 500 lines without a pinned ledger entry | `warn`; the shrink-only ledger is enforced by `scripts/check-file-budget.mjs` in `bun run lint` |
| `import/no-cycle` | A dependency cycle in the module graph (verified: a 2-module cycle is reported; `maxDepth: 20` is traversal depth, not cycle length) | Project module graph, multi-file |

| Check script                      | Enforces                                                                                                                                                                                       | Runs in        |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `scripts/check-suppressions.mjs`  | Every `eslint-disable*` / `oxlint-disable*` carries a reason after `--`; generated files exempt                                                                                                | `bun run lint` |
| `scripts/check-comment-norms.mjs` | Normative comment lines (`must`, `never`, `always`, `should`, `prefer`, `avoid`, `do not`, `invariant`) against a shrink-only per-file ledger — a norm belongs in a rule or a doc, not in code | `bun run lint` |

**Implication for agents:** never "fix" an architecture violation in code-only
silence — the fix is to route the import/name through the canonical surface the
rule names. If a rule is genuinely wrong for the codebase, that's a
CONVENTIONS discussion, and the discussion must update the rule + `.oxlintrc.json`
together, never bypass with `eslint-disable` without a comment explaining the
exemption. New architecture rules are added **after a real violation exists**
(bug → codify → lint rule), never speculatively.

### 2.7 Registration, listeners, and `shared/` layout

Three rules that keep module evaluation predictable:

**Barrels are pure.** Importing any `index.ts` (or a `routes/` entry) must not
execute code. Command, view, and benchmark registration lives in
`app-shell/contributions.ts`, which calls one exported `register*()` function per
module in explicit order. That manifest is the only place the live set is
defined, so it is greppable and boot order is deliberate (the VS Code
`*.contribution.ts` model). Adding a registration means: export `registerX()` from
the owning module, re-export it from that module's barrel, and list it in the
manifest.

**Listeners are disposable.** Every `window`/`document` listener must have a
paired teardown. Which primitive depends on _what the key means_, not on where it
is handled:

| Situation                                                                                  | Use                                                                                                                                                             |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **App-level shortcut** — a command binding, or "close this layer on Escape"                | `useKeybindingScope` from `@workspace/keybindings` (see `features/editor/components/CommandPalette.tsx`)                                                        |
| **Leaf-local keymap** that must ignore typing and only act while the leaf's DOM owns focus | `useEventListener` with an explicit input-target guard (see `features/calendar/components/EventCalendarView.tsx`, `features/canvas/hooks/useCanvasKeyboard.ts`) |
| React component subscribing to any other DOM event                                         | `useEventListener` from `@workspace/utils`                                                                                                                      |
| Imperative class / service                                                                 | `DisposableStore#addEventListener` from `@workspace/utils`                                                                                                      |
| Dismissal of a popover, menu, select, or dialog                                            | the `@workspace/ui` primitive — Base UI owns Escape precedence across nested layers                                                                             |
| Inline editing inside one focused input                                                    | a plain `onKeyDown` prop (do **not** promote it to a window listener)                                                                                           |

The first two rows are the line to get right. A shortcut belongs to the keybinding
system because only that system knows scope precedence and user rebinding; a
leaf-local keymap ("`t` = today, but only when I am not typing in the calendar
search box") cannot be expressed as a global binding without a context key, and
capture-phase interception (canvas Ctrl+C/V overriding the browser's native
clipboard handling) must sit ahead of the `KeybindingListener`'s own window
listener.

A hand-written `addEventListener`/`removeEventListener` pair is acceptable only
when the listener must be attached synchronously inside `pointerdown` (drag
gestures), because a declarative `{ enabled }` hook attaches on the next commit
and drops events in between. `{ once: true }` listeners are also exempt: the
browser detaches them after the first dispatch, so they cannot accumulate —
`basalt/no-unregistered-listeners` skips them.

**`shared/` mirrors `features/`.** Files live in `actions/` (imperative verbs),
`hooks/` (React orchestration), `services/` (stateful singletons/ports),
`components/` (shell-owned chrome), `types/` (contracts), plus the existing
`commands/`, `events/`, `session/`, `gestures/`, `file-dnd/`, `benchmarks/`,
and `events/` (the single vault-batch ingress, ADR-107).
Only `index.ts` sits at the root. Rule of thumb: a file's folder answers "what
kind of thing is this", not "which feature mentioned it first".

---

## 3. State Management

### 3.1 The State Decision Tree

```
Local UI state (accordion open, popover show) → useState
Shared UI state (sidebar open, settings panel) → Zustand
Server/data state (tree nodes, search results) → invoke() in hooks
Vault-derived read state (tags, backlinks, assets, graph data) → the owning feature store, fed by `AppEventBridge` (ADR-107)
Heavy derived state → useMemo in the hook
```

### 3.2 Zustand Rules

- One store per feature. Not one store per slice.
- Store exports actions + selectors. Components never call `set()` directly.
- Use `useTabsStore(s => s.tabs)` selector pattern, not object destructuring (prevents unnecessary re-renders).
- 🚫 Never create a store that mirrors another store (see: the deleted `editorSessionsStore` anti-pattern).

### 3.3 Sync Store → UI Anti-Pattern

```tsx
// ❌ WRONG — zustand echo chamber
useEffect(() => {
  updateSession(group.id, {
    selected: editor.selected,   // mirrors useEditor() state
    content: editor.content,
    backlinks: editor.backlinks,
    ...
  });
}, [editor.backlinks, editor.content, ...]);

// ✅ CORRECT — pass data through props or read directly from the hook
// If another component needs editor state, lift the hook to a shared parent
```

### 3.4 Native Desktop Persistence Rules (Prohibition on Webview `localStorage`)

Basalt is a desktop application with native transactional storage engines (`WorkspaceDb` and `VaultDb`).

- 🚫 **NEVER use webview `localStorage` or `sessionStorage`** for persisting workspace state, user preferences, pinned commands, bookmarks, or layout settings.
- In Electron's Chromium renderer, `localStorage` can be wiped by cache flushes, partition clears, or user profile resets; it does not travel with the user's vault and does not participate in ACID transactions.
- **Vault-scoped state**: tabs, panes, docks, tree expansion, and pinned commands belong to the vault and MUST persist transactionally into `WorkspaceDb` (`.basalt/workspace.redb`) via `save_workspace_snapshot` (ADR-056).
- **Global app state**: app-level settings (active theme, known vault list) persist to `app_data_dir()/config.json`.
- **Vault-interoperable metadata**: user data shared with Obsidian (such as bookmarks and custom hotkeys) persists via native file storage to `.basalt/bookmarks.json` / `.obsidian/bookmarks.json` and `.basalt/hotkeys.json` / `.obsidian/hotkeys.json`.

---

## 4. Component Architecture

### 4.1 UI Components (packages/ui/)

- Props in, DOM out. No host runtime, no IPC, no business logic.
- Internal state allowed: hover, open/close, animation.
- Ref allowed for DOM measurement.
- Event handlers call prop callbacks — never call `invoke()`.

### 4.2 Feature Components (features/)

- Use hooks for all business logic.
- Components are thin — call hooks, pass data to UI primitives.
- 🚫 No `invoke()` calls inside components. Use hooks.

### 4.3 Shell Components (app-shell/)

- Only import from feature `index.ts` files, never deep paths.
- Compose features, pass callbacks between them.
- Keep under 200 lines. If longer, extract sub-components.
- Does NOT contain orchestration logic — that belongs in `shared/`.

### 4.4 Component Named Exports

All React components across `packages/` and `apps/desktop/` MUST use named exports. Default exports (`export default`) are forbidden for components and modules.

```tsx
// ❌ WRONG — default export
const FileNode = memo(function FileNode(props: FileNodeProps) { ... });
export default FileNode;

// ✅ CORRECT — named export
export const FileNode = memo(function FileNode(props: FileNodeProps) { ... });
// or
export function FileNode(props: FileNodeProps) { ... }
```

Why: Named exports guarantee consistent symbol names during project-wide refactoring, eliminate import alias drift across files, and enhance automated search and IDE indexing.

---

## 5. Styling

### 5.1 Colors → `--sat-*` Only

The token contract behind this rule — three layers, alias-never-copy, one meaning
per name, and which tool enforces each invariant — is ADR-096.

```tsx
// ❌ WRONG
<div className="bg-blue-600 text-white">
<div style={{ backgroundColor: '#0f172a' }}>

// ✅ CORRECT
<div className="bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)]">
```

### 5.2 Tailwind → Layout/Spacing Only

```tsx
// ✅ OK — layout & spacing
<div className="flex gap-2 p-4 w-full">

// ❌ WRONG — color via Tailwind
<div className="bg-gray-800 text-white border-gray-700">
```

### 5.3 shadcn → Always Prefer

```
Button, Input, Dialog, ScrollArea, Separator, Tooltip,
ContextMenu, Command, etc.
```

```tsx
// ✅ CORRECT
import { Button } from "@workspace/ui/components/ui/button";
<Button variant="default">Save</Button>

// ❌ WRONG
<button className="px-4 py-2 ...">Save</button>
```

**Migration mandate:** the shadcn migration of hand-rolled UI in `apps/desktop/`
onto `packages/ui/src/components/ui/` primitives is **complete** (ADR-002).
The mandate below is permanent and machine-checked (oxlint plugin
`oxlint-plugins/basalt-architecture.mjs`, wired as errors in `.oxlintrc.json` —
a violation fails `bun run lint` and CI):

- 🚫 NEVER reach directly into `@base-ui/react/*` from `apps/` — if an `ui/*`
  wrapper doesn't exist for a primitive you need (e.g. `switch`, `slider`),
  **add it to `packages/ui/src/components/ui/` first**, then consume the wrapper.
- 🚫 NEVER hand-roll a dialog, modal, context menu, or dropdown where an
  `ui/*` primitive exists — modal chrome means `Dialog`, context menus mean
  `ContextMenu`.
- 🚫 No `title=` tooltips on interactive icon controls — use the `Tooltip`
  primitive (`TooltipProvider` is already mounted in `routes/__root.tsx`).
- ✅ Raw elements still allowed: modal backdrop buttons (`aria-hidden`,
  `tabIndex={-1}`), the `SplitPane` resize sash, `<input type="date">`, and
  editor-surface chrome (`InlineTitle`, `ScrollContainer`, `StatusLine`).
- ✅ New primitives and new features use shadcn from day one.

**Machine-checked, not just documented.** These three bullets are enforced by
oxlint rules in `oxlint-plugins/basalt-architecture.mjs`, wired as errors in
`.oxlintrc.json`, so a violation fails `bun run lint` and CI:

| Bullet above                                | Rule                                          | Exempt sites (inline `eslint-disable-next-line`) |
| ------------------------------------------- | --------------------------------------------- | ------------------------------------------------ |
| direct `@base-ui/react` import from `apps/` | `basalt/no-base-ui-imports-in-apps`           | — none (only via `@workspace/ui`)                |
| hand-rolled dialog/menu/dropdown            | _(structural — the migration plan covers it)_ | —                                                |
| raw `<button>` instead of `Button`          | `basalt/no-raw-button-in-apps`                | modal backdrops, `SplitPane` sash, `InlineTitle` |

Do **not** add disables for convenience — a disable comment names the exempt
category (`-- Modal backdrop`, `-- SplitPane sash`, `-- Editor chrome`). A bare
disable for a migratable site is itself a violation of the spirit; delete the
site instead.

### 5.4 Typography → type roles, not sizes

Chrome type is expressed as a **role**: one class per role, carrying size and
tracking. Prose is expressed through `--sat-editor-*` roles. Neither a pixel size
nor a tracking value belongs in a component (ADR-095).

```tsx
// ✅ role class (size + tracking), or the token when a style object is required
<span className="sat-type-compact">Note.md</span>
<span style={{ fontSize: "var(--sat-type-compact)" }} />
// ❌ machine-rejected by basalt/no-adhoc-font-size (px, rem, raw numbers,
//    and Tailwind's named ramp: text-xs / text-sm / text-base)
<span className="text-[12px]">
<span className="text-sm">
<span style={{ fontSize: 12 }}>
```

| role               | size | tracking | used today (measured, not aspirational)                                   |
| ------------------ | ---- | -------- | ------------------------------------------------------------------------- |
| `sat-type-micro`   | 10px | +0.3px   | palette rows, badge counts, property icons/labels                         |
| `sat-type-label`   | 11px | +0.25px  | palette section headers, metadata, helper text                            |
| `sat-type-compact` | 12px | +0.15px  | property rows, dialog body, secondary menu rows                           |
| `sat-type-body`    | 13px | 0        | file-tree rows, tab labels (`--sat-chrome-tab-font-size`), menus, buttons |
| `sat-type-title`   | 15px | −0.1px   | settings section titles, dialog titles                                    |
| `sat-type-display` | 20px | −0.25px  | empty states                                                              |

Tracking follows size: small type gets air, large type gets tightened (Carbon
ships +0.32px at 12px; Google Fonts: "track carefully or not at all"). Sizes live
in `packages/theme/tokens/base.json` → `type.*`; the role classes live in
`packages/ui/src/styles/typography.css`.

**Prose is separate**: `--sat-editor-font-size` (16px),
`--sat-type-leading-prose` (1.6), `--sat-editor-readable-width` (700px ≈ 88
characters), heading scale `--sat-editor-h1..h6-size` (1.618 → 1.08 em), and the
prose face `--sat-font-prose`. Callouts, table widgets and previews MUST use
those heading tokens — never their own em ladder.

Line height stays with the component for chrome (rows are height-constrained);
prose leading is the token above. `em`/`%` sizes are allowed inside inline styles
where text scales with its context (a widget inside prose); `px`, `rem` and raw
numbers are not, and a Tailwind arbitrary value must be a role token. Canvas
models (Excalidraw elements) and PDF points are exempt: their `fontSize` is not
CSS type.

---

## 6. Code to Delete Immediately

When you encounter any of these, remove them — don't leave them for later:

| Pattern                             | Why                                                                                            |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| Stale example files                 | `simple-component.tsx` — not used anywhere                                                     |
| Duplicate component implementations | Two `scroll-area.tsx` files, one in `ui/` and one loose                                        |
| Dead stores                         | Store with no subscribers or only one subscriber that can use context                          |
| Mirror stores                       | Zustand store that copies another hook's state                                                 |
| Unused plugin/extension systems     | `registerSection`/`unregisterSection` with no plugins                                          |
| Console.log fallbacks               | `callback: () => { if (fn) fn(); else console.log(...) }`                                      |
| Re-export chains of >1 hop          | `layout/index.tsx` that just re-exports from features                                          |
| Banner/box comment blocks           | `// ----` ASCII headers + essays → replace with a 1–3 line doc comment on the code itself (§8) |

---

## 7. TypeScript & Performance

### 7.1 Never use `any`

Use `unknown` and narrow with type guards. No escape hatches.

### 7.2 Prefer `interface` over `type` for object types

```tsx
// ✅
export interface TabModel {
  id: TabId;
  path: string;
  // ...
}

// ✅ — only when you need union/intersection
export type SaveStatus = "saved" | "saving" | "unsaved" | "conflict";
```

### 7.3 Virtualize lists over ~100 items & Keep Rows Light

Use `@tanstack/react-virtual` for file trees, search results, backlinks.

**🚫 NEVER mount portal-heavy primitives per row** (`DropdownMenu`, `ContextMenu`,
`ScrollArea`, `Dialog`, …). They attach portals, window listeners, and
ResizeObservers; per-row copies cause DOM-node explosions and forced reflow
during scroll.

**Tooltips follow the shell rule (§5.3):**

- Icon-only controls get a `Tooltip` carrying the accessible label
  (`ToolbarIconButton`).
- A row gets at most one `Tooltip`, only for information the row cannot show
  (full path, truncated name). Never restate visible text, counts, or the row
  label.
- Use the shell provider delay (`routes/__root.tsx`, 400 ms) and disable the
  tooltip while inline-editing. Never use native `title=` for tooltips.
- Row markup otherwise stays plain HTML; scroll viewports use native
  `overflow-y: auto`.

### 7.4 Batch IPC calls

Never call `invoke()` N times in a loop when one batched call works.

### 7.5 Lazy-load non-critical panels

```tsx
const SettingsPanel = lazy(() => import("./SettingsPanel"));
<Suspense fallback={null}>
  <SettingsPanel />
</Suspense>;
```

### 7.6 Bounded Analytical Queries in Rust

Background analytical queries triggered by note navigation (e.g. `get_unlinked_mentions`, backlink excerpts):

- MUST reject high-frequency stopword terms ($< 3$ characters, e.g. `A`, `to`, `1`).
- MUST bound candidate disk scans (e.g. `take(100)` or `take(50)`) and parallelize reads via Rayon `par_iter()`. Never run unbounded sequential disk reads across the vault.

### 7.7 Non-Blocking Navigation (Write-Behind Cache)

Note switching must be instantaneous memory-to-memory state transitions:

- Tab switches in `EditorController.showTab` MUST NOT synchronously await file writes, Tantivy indexing, or `workspace.redb` transaction syncs.
- Capture dirty state in the in-memory document cache and flush persistence asynchronously in the background.

---

## 8. Comments

### 8.1 🚫 No banner/box comments

Never write ASCII-art section headers or boxed essays. They rot out of sync
with the code, they're noise in diffs and greps, and a file-top essay is
skipped by every reader:

```
// ❌ WRONG
// ---------------------------------------------------------------------------
// MarkdownLeaf — the registered "markdown" leaf type (ADR-011 Phase 2).
//
// Performance model:
//   - ONE EditorView for the whole session; documents are swapped via
//     view.setState() ...
// ---------------------------------------------------------------------------
```

```tsx
// ✅ CORRECT — short doc comment on the thing itself
/**
 * Registered "markdown" leaf. One EditorView per session; documents are
 * swapped via setState() so undo history and cursor survive tab switches.
 * Typing never re-renders React — the doc lives in CM6, not component state.
 */
export function MarkdownLeaf({ tab }: { tab: WorkspaceTab }) {
```

### 8.2 What comments are for

A comment answers a question the code raises but can't answer itself:

| Write a comment that...                                     | Example                                                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Explains **why** this approach over the obvious alternative | `setState() not dispatch — history/cursor survive tab switches`                    |
| States an **invariant** other code depends on               | `vault://file-changed means external change only — self-writes suppressed in Rust` |
| Names a **non-obvious constraint**                          | `debounced — stats are O(n), too slow per keystroke`                               |

Never narrate what the next line of code obviously does. If the comment
restates the code, delete it.

### 8.3 ADR references are footnotes, not explanations

`// Per ADR-011 Phase 2, we do X` explains nothing — it outsources the
explanation to another document the reader must go find. State the reasoning
in the comment itself; cite the ADR afterwards as provenance:

```tsx
// ✅ CORRECT — reasoning inline, ADR as a pointer
// One view + setState doc-swap keeps undo/cursor alive across tab switches
// (rationale: ADR-011).

// ❌ WRONG — name-drop instead of explanation
// As decided in ADR-011 Phase 2, this is the registered markdown leaf.
```

A comment must stand alone after the ADR it cites is renamed, superseded,
or forgotten.

---

### 8.4 Comment tone — written for a serious reader

Comments read as if a careful senior engineer wrote them, because that's the
bar. In committed code:

- 🚫 No agent-mode markers (`ponytail:`, `TEMP diagnosis`, chat-log phrasing).
  A known ceiling is noted plainly: `NOTE: FIFO eviction caps memory; switch
to LRU if hit rate matters.` No prefix theater.
- 🚫 No narration of the agent's process ("as discussed", "per request",
  "fixing T5"). Comments explain the code, never the conversation.
- ✅ Short, declarative, why-first. See §8.2.

---

## 9. File Organization

The detailed per-feature file map lives in
[`docs/conventions/file-org.md`](./docs/conventions/file-org.md); the compact
tree is in `AGENTS.md` (§1. Architecture).

## 10. Commit Message Convention

```
type(scope): description

type: refactor | feat | fix | chore | docs | style | perf
scope: app-shell | editor | tabs | vault | search | settings | ui | packages | rust | plugins


Examples:
refactor(app-shell): merge layout/ and workspace/ into app-shell/
feat(editor): add slash-command menu
fix(vault): handle file-tree click race condition
chore(ui): delete duplicate scroll-area.tsx
```

---

## 11–12. Rust Conventions (backend boundary + domain crates)

Full Rust conventions — thiserror placement, error-variant granularity, wire
contract, `Vault` method naming, module layout, file/function budgets,
newtypes, macros, perf, DRY, dependency direction, pre-implementation
checklist — live in [`docs/conventions/rust.md`](./docs/conventions/rust.md).
Load on demand when working in `crates/basalt-napi/` or `crates/`.

## 13. Shared Frontend Utilities (`@workspace/ui`)

Canonical path utilities (`basename`, `stemOf`, `isMarkdownPath`,
`isCanvasPath`, `isDocumentPath`, `normalizePath`) and path-operation
anti-patterns: [`docs/conventions/shared-utils.md`](./docs/conventions/shared-utils.md).

## 14. Testing

Placement, shared helpers, what tests may assert, custom assertions, and CI:
[`docs/conventions/testing.md`](./docs/conventions/testing.md).
