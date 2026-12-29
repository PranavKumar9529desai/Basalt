# Frontend Examples & Rationale

> Lazy doc, extracted from `CONVENTIONS.md` (2026-11-18). Read it when a rule
> needs its example or its reasoning; the rules themselves stay in
> [`CONVENTIONS.md`](../../CONVENTIONS.md).

## Naming

First-party renderer code is pure `.ts` with zero `.tsx`/`.jsx`; React imports
are confined strictly to `features/drawing/excalidrawMount.ts` using
`React.createElement(Excalidraw, ...)` (`check-ui-contract.mjs` enforces this).

```ts
// ✅ modules
EditorController.ts      exports EditorController
useCanvasNodeVisibility.ts  exports useCanvasNodeVisibility (vendor island only)
features/tabs/types.ts   never tabs.types.ts / tab-types.ts
features/app-shell/      kebab-case for multi-word folders
btn      ← ❌ abbreviations
```

A file named for a hook must export that hook: `useCanvasNodeVisibility.ts`
exporting `useCanvasVisibility` breaks the importer's ability to predict the
symbol.

## Feature layout

```
features/<name>/
├── runtime.ts        ← boot-safe pure descriptor/activation/controllers (host imports)
├── index.ts          ← lazy UI barrel; public import surface for other layers at runtime
├── types.ts          ← domain types and interfaces (only cross-feature type import)
├── lib/              ← pure functions, lib/commands.ts
├── components/       ← native DOM views/controllers (PascalCase or *.native.ts)
└── hooks/            ← view-local signal/native hooks (React hooks only in vendor islands)
```

Contexts/controllers that are not components live in `lib/`. Pure logic
(parsers, geometry, filters) never lives in `components/` or `hooks/`. There
are no Zustand stores.

## Layers

```ts
// ❌ vault importing editor internals
import { EditorController } from "../../editor/lib/controller/controller";

// ✅ feature internals stay in lib/; the UI barrel exports public surfaces only
// features/vault/lib/refreshTree.ts exports VaultTreeRefreshController, owned
// and configured by the vault runtime; features/vault/index.ts exports
// VaultTreeIndex, findVaultNode, decodeBinaryTree, and native mounts.

// ✅ shared/ wires features together through public surfaces
import { findVaultNode, decodeBinaryTree } from "../features/vault";
import { configureBasesHost } from "../features/bases";
```

A feature may import **types only** from another feature's `types.ts`, never
re-export them.

## Imperative workspace shell (ADR-0139, ADR-0147, amended ADR-0149/0151)

`features/workspace` builds its own DOM and stays React-free and Zustand-free;
native `BasaltView` instances mount directly on each leaf's stable `contentEl`
through `ViewHost` (in the vault runtime / app-shell wiring).

```ts
// ✅ a workspace class owns its element and its children's geometry
class WorkspaceLeaf extends WorkspaceItem {
  readonly containerEl: HTMLElement;
  readonly contentEl: HTMLElement;
  detach(): void { this.containerEl.remove(); }
}

// ❌ React inside core/ — the move path must not reconcile a component tree
import { useState } from "react";
```

`ViewHost` mounts every native `BasaltView` once per stable leaf on its
`contentEl` (lazy first-visible); reparenting `leaf.containerEl` keeps the same
`contentEl` and view instance, so nothing remounts or loses editor state:

```ts
// ✅ native BasaltView mount owned by ViewHost (app-shell/views/)
const view = descriptor.createView();
view.mount(leaf.contentEl, ctx);

// ❌ a new root per pane: moving the pane destroys editor scroll,
//    selection and undo history
```

All views including Canvas and Drawing are native imperative `BasaltView`s;
`vendorEscapeRoot.tsx` is deleted, and `features/drawing/excalidrawMount.ts`
is the sole lazy leaf-local `React.createElement(Excalidraw)` mount.

The shell's gesture modules own frame-wide listeners per gesture through one
`DisposableStore`; the `DragController` is the only drag pipeline (no
`@dnd-kit/*`), and its hit-testing, drop-overlay morph and fake-target preview
are plain functions over bounding rects.

Each workspace class keeps its own file under `core/` (`WorkspaceItem.ts`,
`WorkspaceSplit.ts`, `WorkspaceSidedock.ts`, `WorkspaceTabs.ts`,
`WorkspaceLeaf.ts`, `WorkspaceRibbon.ts`, `Workspace.ts`), so `max-file-lines`
stays green without a ledger entry; the only compatibility module is
`persistence/migrateToV5.ts`. The current shell/boot/ownership model is in
[`ARCHITECTURE.md`](../../ARCHITECTURE.md) §2/§5.

## App hub and pull-on-read (ADR-0139)

```ts
// ✅ pull on mount, refresh on the event that names your data
function mountTagView(ctx: ViewMountContext, container: HTMLElement) {
  const pull = () =>
    void loadTagRecords(() =>
      ctx.app.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  pull();
  ctx.disposables.add(ctx.app.events.on("vault:reset", pull));
  // render into container from the pulled data
}

// ❌ mirror store fed by an event bridge — a second copy that drifts
ctx.app.events.on("vault:changed", () => {
  mirroredBacklinks = extractBacklinks(note);
});
```

The hub is a plain object (`shared/app/`), never a React context; hidden and
collapsed views issue no reads. Vault-derived reads go through the hub's
endpoint tables/native view ports (`ctx.app` capabilities, `app.vault`,
`app.endpoints`); `app.metadata` does not exist. Internal vault wiring in
`app-shell/appRuntime.ts` (`AppRuntime`, `getRegisteredAppRuntime`) and
`app-shell/viewServices.ts` (`ViewServicesBundle`, `createViewServices`,
`PickerServices`) passes services explicitly to native view descriptors; they
are not global service locators. A vault runtime owns one `DisposableStore`,
rebuilt on vault switch; pre-vault surfaces use the boot/session endpoint seam.
See [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §2–§4.

## File budgets

Budgets are smell signals (numbers moved here from `CONVENTIONS.md` §2): 4 hooks per feature, 2 store files per feature (core + persistence), 15 barrel exports, 200 lines per component, 150 per hook, 300 per package module. A 400-line dense buffer manager read top-to-bottom
stays whole; a 150-line file interleaving state, policy, and verbs splits. The
test is cohesion: does size track one growing responsibility (keep) or mixed
jobs (split)?

## State anti-pattern

```ts
// ❌ mirror store fed by events — a second copy that drifts
const mirrored: Record<string, string> = {};
ctx.app.events.on("vault:links-changed", () => {
  mirrored[path] = renderBacklinks(note);
});

// ✅ pull on read into the owning view; keep only local presentation state
```

## Styling

```ts
// ❌ raw palette / hex
row.className = "bg-blue-600 text-white";
row.style.backgroundColor = "#0f172a";

// ✅ tokens
row.className = "bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)]";

// ✅ vanilla primitive mount (over @ui-sdk/core)
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
const save = mountVanillaButton({ ariaLabel: "Save", onClick: saveNote });
toolbar.appendChild(save.element);

// ❌ hand-rolled interactive button without a primitive
const raw = document.createElement("button");
raw.className = "px-4 py-2 bg-[var(--sat-accent-primary)] rounded";
raw.textContent = "Save";
```

## UI SDK primitives

Native controls mount through `packages/ui/src/components/ui/vanilla-primitive/`
over pinned `@ui-sdk/core` (ADR-0136/0151). One private renderer adapter
(`vanilla-primitive/renderer-adapter.ts`) owns all vendor renderer imports and
bakes in `--sat-*` tokens; callers import the mounts from
`@workspace/ui/components/ui/vanilla-primitive` and never `@ui-sdk/*`. The
agent bridge imports `createAgent` only through
`@workspace/ui/components/ui/agent`. There are no first-party React adapters;
React lives only in the quarantined vendor islands.

```ts
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaPopover,
  mountVanillaSegmentedControl,
  mountVanillaSelect,
  mountVanillaTooltip,
  mountVanillaToggle,
} from "@workspace/ui/components/ui/vanilla-primitive";

// Controls mount on real DOM, expose the vendor agent surface, and update in place.
const filter = mountVanillaInput({
  ariaLabel: "Filter notes",
  attributes: { placeholder: "Filter…" },
  onValueChange: (value) => applyFilter(value),
});
ctx.disposables.add(() => filter.destroy());

// Single-select rows use segmented control (reconciles `items` by value).
const mode = mountVanillaSegmentedControl({
  ariaLabel: "File kind",
  items: [
    { value: "notes", text: "Notes" },
    { value: "assets", text: "Assets" },
  ],
  value: "notes",
  onValueChange: (value) => setMode(value),
});
ctx.disposables.add(() => mode.destroy());

// Menus/popovers/selects/dialogs/tooltips use the vanilla mounts; never `title=`.
const tip = mountVanillaTooltip({ triggerEl: filter.element, text: "Filter notes" });
ctx.disposables.add(() => tip.destroy());
```

Mounts own attribute merge, class/style composition, part binding, and
mount/update/destroy lifecycle; destroy every handle in the view's
`DisposableStore`. Dialog/popover content appends lazily to `container` or
`document.body`.

Silent failures (no error, wrong behavior):

- The bare `@layer ui-sdk;` declaration missing or below Tailwind in the
  global stylesheet (`App.css` opens with it — that bare form is the used
  mechanism, not a `layer.css` import): layer order is fixed at first
  declaration, so a late or missing declaration lets vendor defaults
  override our styles.
- Bare `data-checked:` instead of `data-[checked]:` for valued attributes —
  Tailwind generates nothing. Boolean attrs (`data-open`, `data-pressed`,
  `data-disabled`) are fine bare.
- `side="inline-start"` — accepted upstream, wrong here; use `start`/`end`.
- No `Portal`/`Positioner` parts or provider wrappers (`TooltipProvider` and
  kin) — ui-sdk has neither.
- No `render`/`nativeButton` props on vanilla mounts: they bind real DOM
  elements directly.
- Slider values are arrays even for one thumb; checkbox indeterminate is a
  string state; select values are nullable. Follow the mount option types.
- `z-50` / `overflow` fixes around a popup — popups are top-layer/in-place;
  a clipped popup means a wrapping clickable ancestor is the bug.

### Typography roles (measured, not aspirational)

| role               | size | tracking | used today                                                   |
| ------------------ | ---- | -------- | ------------------------------------------------------------ |
| `sat-type-micro`   | 10px | +0.3px   | palette rows, badge counts, property icons/labels             |
| `sat-type-label`   | 11px | +0.25px  | palette section headers, metadata, helper text                |
| `sat-type-compact` | 12px | +0.15px  | property rows, dialog body, secondary menu rows               |
| `sat-type-body`    | 13px | 0        | file-tree rows, tab labels, menus, buttons                    |
| `sat-type-title`   | 15px | −0.1px   | settings section titles, dialog titles                        |
| `sat-type-display` | 20px | −0.25px  | empty states                                                  |

```tsx
// ✅ role class, or the token when a style object is required
<span className="sat-type-compact">Note.md</span>
<span style={{ fontSize: "var(--sat-type-compact)" }} />

// ❌ rejected by the typography convention (components use role classes;
//     stylesheet literals are checked by check-tokens.mjs)
<span className="text-[12px]">
<span className="text-sm">
<span style={{ fontSize: 12 }}>
```

Tracking follows size: Carbon ships +0.32px at 12px; Google Fonts' rule is
"track carefully or not at all". Prose is separate: `--sat-editor-font-size`
(16px), `--sat-type-leading-prose` (1.6), `--sat-editor-readable-width`
(700px ≈ 88 characters), heading scale `--sat-editor-h1..h6-size`
(1.618 → 1.08 em), face `--sat-font-prose`.

## TypeScript

```tsx
// ✅ object shape
export interface TabModel {
  id: TabId;
  path: string;
}

// ✅ union only
export type SaveStatus = "saved" | "saving" | "unsaved" | "conflict";
```

## Modules

```ts
// ❌ default export
export default function createFileNode(props: FileNodeProps) { ... }

// ✅ named export
export function createFileNode(props: FileNodeProps) { ... }
```

Why: named exports guarantee consistent symbol names during refactors,
eliminate import alias drift, and keep automated search and IDE indexing exact.

## Comments

```ts
// ❌ banner + essay
// ---------------------------------------------------------------------------
// MarkdownView — the registered "markdown" view (ADR-011 Phase 2).
//
// Performance model:
//   - ONE EditorView for the whole session; documents are swapped via
//     view.setState() ...
// ---------------------------------------------------------------------------

// ✅ short doc comment on the thing itself
/**
 * Registered "markdown" view. One EditorView per session; documents are
 * swapped via setState() so undo history and cursor survive tab switches.
 * Typing never touches DOM state — the doc lives in CM6, not a store.
 */
export function mountMarkdownView(ctx: ViewMountContext, container: HTMLElement) {
```

```ts
// ✅ reasoning inline, ADR as provenance
// One view + setState doc-swap keeps undo/cursor alive across tab switches
// (rationale: ADR-011).

// ❌ outsourced explanation
// As decided in ADR-011 Phase 2, this is the registered markdown view.
```

```ts
// Known-ceiling notes are plain, not prefixed theater:
// NOTE: FIFO eviction caps memory; switch to LRU if hit rate matters.
```

## Lazy loading

```ts
// ✅ lazy UI entry: dynamic import on first mount, never a top-level import
const { mountSettingsModal } = await import("../features/settings");
const settings = mountSettingsModal({
  keymap,
  getEndpoints: () => app.endpoints,
});
ctx.disposables.add(() => settings.destroy());
```

## Token economy for these docs

`AGENTS.md` and `CONVENTIONS.md` load in every session; examples here do not.
When a rule needs a new example, add it here and leave the rule one line long.



## UI Anti-Slop & Materiality Contract

Enforced by `packages/theme/gates.ts`, `scripts/checks/check-tokens.mjs`, and `scripts/checks/check-ui-contract.mjs` (plus `code-review` on visual PRs):

1. **Canonical materiality tokens:** Prefer `--sat-wash-hover`, `--sat-wash-active`, `--sat-wash-accent`, and `--sat-layout-border-subtle` over opaque `surface-3` hovers or ad-hoc mixes. Always mix in `oklch`, never `srgb` [lint: `check-tokens`].
2. **Floating surface polarity:** Popovers, menus, dialogs, and hover-peeks sit on `--sat-editor-popover-bg` with `--sat-shadow-lg` / `--sat-shadow-md` — never recessed `--sat-surface-2` or raw Tailwind `shadow-md`/`shadow-lg` [lint: `check-ui-contract`].
3. **Concentric geometry & full-width grids:** Nested items inside padded overlays obey `R_inner = max(4px, R_outer - padding)` (`8px` + `4px` pad → `4px`; `10px` + `4px` pad → `6px`). Icon grids inside popovers use `repeat(N, 1fr)`, never fixed pixel tracks that leave dead right-side gaps.
4. **Zero decorative slop:** Do not add unrequested logos, marketing taglines, item counters (`1 / 8`), or obvious `Close menu · esc` footers to utilitarian desktop surfaces (empty tabs, slash menus, toolbars, pickers).
5. **Zero-reflow drawers & reduced motion:** Collapsible docks lock inner content to `--dock-width` and delay `visibility: hidden` until close completes; every `@keyframes` file must ship a `prefers-reduced-motion` rule [lint: `check-ui-contract`]. Verify UI changes visually via `agent:screenshot` on both `dark` and `paper`/`light`.

## T27 Agent Decision Rules (pointer-style, context-doc caps)

- **toggle vs segmented vs radio**: radio is a no-go (no shipped radio primitive); toggle owns pressed semantics via `mountVanillaToggle`; `mountVanillaSegmentedControl` is the shipped control for single-select rows (`basalt/no-bridge-token-classes` guards token classes).

- **combobox policy**: typed/filter inputs use `mountVanillaInput` or the shared prompt/picker surfaces (`PromptShell`, `FilePickerSurface`, `CommandPaletteSurface`); menus/popovers/selects use the vanilla mounts. Never hand-roll portal/positioning or a parallel descriptor table.

- **alert-dialog semantics**: `mountConfirmDialog` drives `@ui-sdk/core` dialog semantics with explicit `data-agent-confirm` sentences; pending actions refuse Cancel/Escape and surface inline errors rather than silent close.

- **per-row mount budget**: at most one popup/menu/tooltip per data row outside virtualization; virtualized per-row tooltips are accepted per ADR-0136; closed menu/popover per row is a no-go.

- **sat-token baking rules**: mounts/helpers bake `--sat-*` tokens (`basalt/no-bridge-token-classes` enforces this in `packages/ui`). No shadcn token classes (`bg-primary`, etc.) in package string/className literals or `cn()`/`cva()` templates.

- **Shared search/filter inputs**: search-like fields reuse the canonical prompt/picker input surfaces (`PromptHeader` + shared input classes, `FilePickerSurface`) instead of inline clones; `check-ui-contract.mjs` guards the listed removed modules/importers.
## Vault read model (ADR-107, read side superseded by ADR-0139/0140)

The write side has one choke point (ADR-063); the read side has one ingress.

- **data family** — the vault-derived read groups: tree, tags, links,
  notes/metadata. Reads go through the generated endpoint tables bound to the
  hub transport (`app.endpoints`; runtime views reach them via explicit
  `ctx.app` capabilities and the internal `ViewServicesBundle` wired in
  `app-shell/viewServices.ts`). A new surface reuses the existing pull
  pattern instead of inventing a second cache or refresh rule.
- **change batch** — `Vault` emits one `VaultChange` per mutation. The host
  `ChangePublisher` coalesces app and external changes into one
  `vault://batch-file-changed` `{ generation, revision, origin, changes,
  flags, truncated }`. Generation is owned by `vault::stage`; a stale batch
  is dropped.
- **invalidation** — `shared/app/eventIngress.ts` is the only raw
  `vault://batch-file-changed` subscriber. It fences batches by generation and
  revision, then emits `vault:changed` (and `vault:external-changed` for non-app
  origins, plus `vault:structure-changed`/`vault:links-changed`) on
  `app.events`. Views and controllers subscribe to those typed topics and
  re-read the family they render; they do not keep a copy. An epoch captured
  before an await discards a read that started before a vault switch.
- **derived read** — a visible view pulls on mount and after a targeted
  invalidation through its native controller and generated endpoint tables
  (for example `VaultTreeRefreshController` in
  `features/vault/lib/refreshTree.ts` or the native view's own pull path);
  hidden/collapsed views issue no reads. Raw `listen("vault:…")` is
  lint-rejected outside `shared/app/`; `basalt/no-direct-vault-reads` only
  checks legacy literal `invoke`/`coreBulk` calls, so endpoint-table usage
  relies on this convention.
- **invalid frontmatter** — a block the indexer cannot parse. The properties
  widget is not offered; the note shows the raw YAML with an `InvalidYaml`
  diagnostic so the text stays editable and the panel cannot disagree with the
  index.
