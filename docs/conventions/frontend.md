# Frontend Examples & Rationale

> Lazy doc, extracted from `CONVENTIONS.md` (2026-11-18). Read it when a rule
> needs its example or its reasoning; the rules themselves stay in
> [`CONVENTIONS.md`](../../CONVENTIONS.md).

## Naming

```tsx
// ✅ components
EditorComponent.tsx      exports EditorComponent
useEditor.ts             exports useEditor
features/tabs/types.ts   never tabs.types.ts / tab-types.ts
features/app-shell/      kebab-case for multi-word folders
btn      ← ❌ abbreviations
```

A file named for a hook must export that hook: `useWorkspaceToggleStore.ts`
exporting `useWorkspaceToggle` breaks the importer's ability to predict the
symbol.

## Feature layout

```
features/<name>/
├── index.ts          ← barrel: the ONLY public import surface for other layers
├── types.ts          ← domain types and interfaces
├── lib/              ← pure functions, lib/commands.ts
├── store/            ← Zustand slice(s), or store.ts when there is exactly one
├── hooks/            ← feature React hooks
└── components/       ← PascalCase.tsx, named exports only
```

Contexts that are not components live in `lib/` (e.g. `lib/CanvasContext.ts`).
Pure logic (parsers, geometry, filters) never lives in `components/` or `hooks/`.

## Layers

```ts
// ❌ vault importing editor internals
import { useEditor } from "../../editor/hooks/useEditor";

// ✅ the owning feature re-exports what the shell needs
export { useVaultTree } from "./hooks/useVaultTree";

// ✅ shared/ wires features together
import { useVaultController } from "../features/vault";
import { TagsView } from "../features/tags";
```

A feature may import **types only** from another feature's `types.ts`, never
re-export them.

## Imperative workspace shell (ADR-0139, ADR-0147)

`features/workspace` builds its own DOM and stays React-free and Zustand-free;
`LeafPortalHost` (in the app shell) is the React adapter that mounts leaf views.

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

One `LeafPortalHost` mounts every leaf view; reparenting `leaf.containerEl`
never changes the React parent, so nothing unmounts:

```tsx
// ✅ in app-shell/LeafPortalHost.tsx
createPortal(<LeafView key={leaf.id} leaf={leaf} />, leaf.contentEl);

// ❌ a React root per pane: moving the pane destroys CodeMirror scroll,
//    selection and undo history
```

The shell's gesture modules own frame-wide listeners per gesture through one
`DisposableStore`; the `DragController` is the only drag pipeline (no
`@dnd-kit/*`), and its hit-testing, drop-overlay morph and fake-target preview
are plain functions over bounding rects.

Each workspace class keeps its own file under `core/` (`WorkspaceItem.ts`,
`WorkspaceSplit.ts`, `WorkspaceSidedock.ts`, `WorkspaceTabs.ts`,
`WorkspaceLeaf.ts`, `WorkspaceRibbon.ts`, `Workspace.ts`), so `max-file-lines`
stays green without a ledger entry; the only compatibility module is
`persistence/migrateV3ToV4.ts`. The current shell/boot/ownership model is in
[`ARCHITECTURE.md`](../../ARCHITECTURE.md) §2/§5.

## App hub and pull-on-read (ADR-0139)

```ts
// ✅ pull on mount, refresh on the event that names your data
const app = getAppRuntime()?.app; // or passed as a prop from the shell
useEffect(() => {
  if (!app) return;
  const reload = () =>
    void loadTagRecords(() =>
      app.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  reload();
  const off = app.events.on("vault:reset", reload);
  return () => off();
}, [app]);

// ❌ mirror store fed by an event bridge — a second copy that drifts
useEffect(() => {
  setBacklinks(extractBacklinks(note));
}, [path, revision]);
```

The hub is a plain object (`shared/app/`), never a React context; hidden and
collapsed views issue no reads. Vault-derived reads go through the hub's
endpoint tables/shared hooks (`app.vault`, `app.endpoints`, `ViewServices` in
the runtime); `app.metadata` does not exist. A vault runtime owns one
`DisposableStore`, rebuilt on vault switch; pre-vault surfaces use the
boot/session endpoint seam, not hub/view services. See
[`ARCHITECTURE.md`](../../ARCHITECTURE.md) §2–§4.

## File budgets

Budgets are smell signals (numbers moved here from `CONVENTIONS.md` §2): 4 hooks per feature, 2 store files per feature (core + persistence), 15 barrel exports, 200 lines per component, 150 per hook, 300 per package module. A 400-line dense buffer manager read top-to-bottom
stays whole; a 150-line file interleaving state, policy, and verbs splits. The
test is cohesion: does size track one growing responsibility (keep) or mixed
jobs (split)?

## State anti-pattern

```tsx
// ❌ zustand echo chamber — store mirrors the hook
useEffect(() => {
  updateSession(group.id, {
    selected: editor.selected,
    content: editor.content,
    backlinks: editor.backlinks,
  });
}, [editor.backlinks, editor.content, ...]);

// ✅ pass data through props, or lift the hook to a shared parent
```

## Styling

```tsx
// ❌ raw palette / hex
<div className="bg-blue-600 text-white">
<div style={{ backgroundColor: "#0f172a" }}>

// ✅ tokens
<div className="bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)]">

// ✅ shadcn primitive
import { Button } from "@workspace/ui/components/ui/button";
<Button variant="default">Save</Button>

// ❌ hand-rolled
<button className="px-4 py-2 bg-[var(--sat-accent-primary)] rounded">Save</button>
```

## UI SDK primitives

Adapters in `packages/ui/src/components/ui/` wrap `@ui-sdk/react` (pinned in
the root catalog) and bake in `--sat-*` tokens; callers import the adapter,
never `@ui-sdk/*` — lint enforces the seam. The version-matched docs ship in
the package: `node_modules/@ui-sdk/react/docs/llms.txt` is the index, then
`docs/components/<name>.md` per component. Read the page before using an unseen
prop; never read `dist/`. Full seam map and cheat-sheet: the `basalt-ui` skill;
upstream guidance is vendored at `.agents/skills/ui-sdk/`.

```tsx
// ✅ adapter absorbs the vendor idiom (single value is T | null, placeholder
//    on the root); the feature sees only its own empty state
<Select placeholder="Unassigned" value={assignee ?? null} onValueChange={setAssignee}>
  <SelectTrigger><SelectValue /></SelectTrigger>
  <SelectContent>{people.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
</Select>

// ✅ slider is array-native on the adapter surface, even for one thumb
<Slider.Root value={[size]} onValueChange={([next]) => setSize(next ?? size)}>

// ✅ menu actions ride the item-level wrapper surface (onSelect / onClick);
//    the vendor root onAction is not exposed
<DropdownMenu>
  <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem value="rename" onSelect={rename}>Rename</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>

// ✅ checkbox indeterminate is a string state, styled via data-indeterminate
<Checkbox checked="indeterminate" onCheckedChange={toggleAll} aria-label="Select all" />

// ✅ calendar values are ISO strings on the adapter surface; the adapter has
//    no today helper — pass an ISO string via `today` or omit it (browser
//    today) — never a Date, never a vendor import
<Calendar value={due} onValueChange={setDue} min={today} />
```

Silent failures (no error, wrong behavior):

- The bare `@layer ui-sdk;` declaration missing or below Tailwind in the
  global stylesheet (`App.css` opens with it — that bare form is the used
  mechanism, not a `layer.css` import): layer order is fixed at first
  declaration, so a late or missing declaration lets vendor defaults
  override adapter styles.
- Bare `data-selected:` instead of `data-[selected]:` — Tailwind generates
  nothing. Boolean attrs (`data-open`, `data-checked`) are fine bare.
- `side="inline-start"` — accepted upstream, wrong here; use `start`/`end`.
- Importing `Portal`/`Positioner` parts or mounting a provider (`TooltipProvider`
  and kin) — ui-sdk has neither; popups render in place in the top layer.
- `nativeButton` on `render` — ui-sdk has no such prop and ignores it
  silently. Use `render` (element or `(props, state) => node`) alone.
- A scalar (non-array) slider value, non-root select `placeholder`, boolean
  checkbox "indeterminate", `Date` calendar values — each compiles or renders
  and lies.
- `z-50` / `overflow` fixes around a popup — popups are top-layer and in-place;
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

## Components

```tsx
// ❌ default export
const FileNode = memo(function FileNode(props: FileNodeProps) { ... });
export default FileNode;

// ✅ named export
export const FileNode = memo(function FileNode(props: FileNodeProps) { ... });
```

Why: named exports guarantee consistent symbol names during refactors,
eliminate import alias drift, and keep automated search and IDE indexing exact.

## Comments

```tsx
// ❌ banner + essay
// ---------------------------------------------------------------------------
// MarkdownLeaf — the registered "markdown" leaf type (ADR-011 Phase 2).
//
// Performance model:
//   - ONE EditorView for the whole session; documents are swapped via
//     view.setState() ...
// ---------------------------------------------------------------------------

// ✅ short doc comment on the thing itself
/**
 * Registered "markdown" leaf. One EditorView per session; documents are
 * swapped via setState() so undo history and cursor survive tab switches.
 * Typing never re-renders React — the doc lives in CM6, not component state.
 */
export function MarkdownLeaf({ tab }: { tab: WorkspaceTab }) {
```

```tsx
// ✅ reasoning inline, ADR as provenance
// One view + setState doc-swap keeps undo/cursor alive across tab switches
// (rationale: ADR-011).

// ❌ outsourced explanation
// As decided in ADR-011 Phase 2, this is the registered markdown leaf.
```

```tsx
// Known-ceiling notes are plain, not prefixed theater:
// NOTE: FIFO eviction caps memory; switch to LRU if hit rate matters.
```

## Lazy loading

```tsx
const SettingsPanel = lazy(() => import("./SettingsPanel"));
<Suspense fallback={null}>
  <SettingsPanel />
</Suspense>;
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

- **toggle vs segmented vs radio**: radio is a no-go (no shipped adapter); toggle owns pressed semantics via Toggle adapter; segmentedControl is the shipped adapter for single-select rows (basalt/no-bridge-token-classes guards token classes).

- **combobox policy**: ship the autocomplete adapter (FilterValueInput) as the canonical surface; use combobox/autocomplete adapters for typed input; never hand-roll portal/positioning — the adapter absorbs it.

- **alert-dialog semantics**: ConfirmDialog on the alert-dialog adapter uses explicit `data-agent-confirm` sentences; pending actions refuse Escape; destructive deletals surface inline errors rather than silent close.

- **per-row mount budget**: at most one popup/menu/tooltip per data row outside virtualization; virtualized per-row tooltips are accepted per ADR-0136; closed menu/popover per row is a no-go.

- **sat-token baking rules**: adapters bake `--sat-*` tokens (basalt/no-bridge-token-classes enforces this). No shadcn token classes (`bg-primary`, etc.) in adapter string/className literals or `cn()`/`cva()` templates.

- **SearchInput is the only search field**: all search-like inputs should resolve to the canonical SearchInput adapter; no clone constructions (PaneFilterInput, inline copies) — guidance, with `check-ui-contract.mjs` guarding the listed removed modules/importers.
## Vault read model (ADR-107, read side superseded by ADR-0139/0140)

The write side has one choke point (ADR-063); the read side has one ingress.

- **data family** — the vault-derived read groups: tree, tags, links, assets,
  notes/metadata. Reads go through the generated endpoint tables bound to the
  hub transport (`app.endpoints`; runtime views reach them via installed
  `ViewServices`/shared hooks). A new surface reuses the existing pull hook
  pattern instead of inventing a second cache or refresh rule.
- **change batch** — `Vault` emits one `VaultChange` per mutation. The host
  `ChangePublisher` coalesces app and external changes into one
  `vault://batch-file-changed` `{ generation, revision, origin, changes,
  flags, truncated }`. Generation is owned by `vault::stage`; a stale batch
  is dropped.
- **invalidation** — `app.events` is the only `vault://batch-file-changed`
  listener; it fans a targeted invalidation to subscribers. A view re-reads
  the family it renders; it does not keep a copy. An epoch captured before an
  await discards a read that started before a vault switch.
- **derived read** — a visible view pulls on mount and after a targeted
  invalidation through existing hooks/actions (e.g. `useVisiblePathQuery`,
  `useTagCounts`, `useAssetsData`, `refreshVaultTree`); hidden/collapsed views
  issue no reads. Raw `listen("vault:…")` is lint-rejected outside
  `shared/app/`; `basalt/no-direct-vault-reads` only checks legacy literal
  `invoke`/`coreBulk` calls, so endpoint-table usage relies on this convention.
- **invalid frontmatter** — a block the indexer cannot parse. The properties
  widget is not offered; the note shows the raw YAML with an `InvalidYaml`
  diagnostic so the text stays editable and the panel cannot disagree with the
  index.
