# Frontend Reduction Plan — measurable deletion, not aesthetic refactoring

Status: **proposal for discussion, unexecuted.**
Scope: `apps/desktop/src/renderer/**` (473 non-test files, 57,074 lines) plus the
`packages/*` they depend on. Follows Phase D of
`docs/frontend-maintainability-plan.md`.

The goal here is different from Phase D. Phase D made the codebase *enforceable*.
This phase makes it *smaller*: fewer files, fewer exports, fewer parallel
implementations of the same idea. "Smaller" is measured, not asserted.

---

## 1. Thesis

The codebase does not have a proliferation-of-abstractions problem; it has a
**proliferation-of-instances** problem:

- 20 Zustand stores, of which **7** are modal open/close booleans.
- **7** `*Modal.tsx` and **3** `*Picker` components, each wiring its own shell.
- **129** `invoke()` call sites with **47** hand-written `try { await invoke } catch`
  blocks, each inventing its own error surface.
- **181 unused exports** and **148 unused exported types** per `knip` (raw, unconfigured).
- 5 different implementations of "list of rows with keyboard selection".

The fix is not a framework. It is: measure, then delete or collapse, one cluster at
a time, with the collapse justified by a count rather than by taste.

Equally important: **four plausible abstractions measured below should not be built.**
An audit that only adds proposals is not an audit.

---

## 2. Measurement (and what it corrected)

| Signal | Number | How measured |
| --- | --- | --- |
| Non-test renderer files / lines | 473 / 57,074 | `find … ! -name '*.test.*'` + `wc` |
| `invoke()` call sites | 129 | grep |
| `try { … await invoke` blocks | 47 | grep -A3 |
| `useEffect` | 121 | grep |
| Zustand stores (`create<`) | 20 | grep |
| Stores exposing `isOpen: boolean` | 7 | grep |
| `*Modal.tsx` / `*Picker` components | 7 / 3 | filename scan |
| Duplicate 60+ char `className` strings | top repeat is 8× | sort \| uniq -c |
| Elements matching a search-input shape (`IconSearch` + input + clear) | 7 | scout + spot check |
| Spinner markup (`animate-spin`) | 5 | scout |
| Raw `keydown` listeners remaining after Phase D | 5 | grep |
| `knip` unused files | 34 | `bunx knip` |
| `knip` unused exports / types | 181 / 148 | `bunx knip` |
| Unused devDependencies | 9 | `bunx knip` |

### 2.1 Corrections — claims that did not survive verification

1. **`EmptyState` is not under-used.** A scout reported one consumer; there are
   **5** plus the primitive's own tests. The 8× repeated centring `className` is
   inside *other* components' local markup, not a missing primitive. **No action.**
2. **`useAsyncResource` is not worth building.** The load-on-mount +
   loading/error cluster has **5** sites (`assets/store`, `useSnippets`,
   `useFileRecovery`, `useVaultMutations`, `deleteFlow`) and each has a different
   shape (store vs hook vs pure flow; one needs cancellation, two need refresh).
   A generic hook would be a wrapper around six lines that every caller then
   configures differently. **Rejected — see §5.**
3. **No hand-rolled debounce remains in canvas/drawing/kanban** (0 `setTimeout`
   matches). The "4 debounce implementations" claim was wrong; `useDebouncedDocument`
   already covers the document path. **No action.**
4. **R6's two claims are both wrong.** `escapeHtml` is defined exactly once
   (`packages/editor/src/block-widgets/utils.ts:8`) — no duplicate. And the manual
   path normalisations (`PluginIframeLeaf.tsx:103`, `useViewServices.ts:62,227`)
   cannot be swapped for `normalizePath`: that helper *strips leading slashes*
   (`paths.ts:179-185`), while those call sites depend on preserving them.
   Replacing them would be a behavioural change dressed as a cleanup. **R6 dropped.**
5. **`knip`'s 34 "unused files" are mostly false positives**: Electron entry
   points (`main/index.ts`, `preload/index.ts`, `core/addon.ts`), standalone
   `scripts/*`, and the example plugin `plugins/examples/pomodoro/ui/**` are not in
   the app graph. Three are genuinely dead, verified individually:

   | File | Verification |
   | --- | --- |
   | `shared/actions/deletedFilePurge.ts` | only self-reference |
   | `packages/keybindings/src/persistence.ts` | no importer anywhere |
   | `features/calendar/components/EventCalendarView.css` | never imported |
   | `@dnd-kit/utilities` (devDep) | only mentioned in a comment |

   The 181/148 export counts are therefore **approximate until knip is configured**
   with the real entry points. That is workstream R1, not a deletion list.

---

## 3. Upstream references

### 3.1 One overlay host — VS Code `IContextViewService`

`platform/contextview/browser/contextView.ts`:

```ts
showContextView(delegate: IContextViewDelegate, container?: HTMLElement): IOpenContextView;
hideContextView(data?: any): void;
getContextViewElement(): HTMLElement;
```

with

```ts
interface IContextViewDelegate {
  getAnchor(): HTMLElement | StandardMouseEvent | IAnchor;
  render(container: HTMLElement, context?: IContextViewRenderContext): IDisposable;
  onHide?(data?: any): void;
  layer?: number;          // higher layers render above lower ones
  hostAsPopover?: boolean; // focus isolation + outside-press dismissal for free
}
```

One service, one DOM host, callers supply an anchor and a render callback. Basalt
instead has **7 separate `isOpen` stores** and a 10 KB `app-shell/Overlays.tsx`
that hand-mounts eight lazy children.

### 3.2 One list widget — VS Code `ListWidget`

`base/browser/ui/list/listWidget.ts` takes its variation as *providers*, not as
subclasses:

```ts
interface IListOptions<T> {
  identityProvider?: IIdentityProvider<T>;
  dnd?: IListDragAndDrop<T>;
  keyboardNavigationLabelProvider?: IKeyboardNavigationLabelProvider<T>;
  multipleSelectionController?: IMultipleSelectionController<T>;
  accessibilityProvider?: IListAccessibilityProvider<T>;
}
```

The explorer, SCM, problems, and settings all render through this one widget.
Basalt renders each list with bespoke row components and its own selection index.

### 3.3 Menus are data — VS Code `Action2` / `MenuId`

`platform/actions/common/actions.ts` registers **265** `MenuId`s; a context menu
is `{ menuId, contextKeyService, getActions?() }` handed to one service, not a
bespoke JSX builder. Basalt has three separate context-menu builders
(`FileTreeContextMenu`, `CanvasContextMenu`, `GraphContextMenu`).

### 3.4 Disposal — Obsidian `Component.register*`

Already adopted in Phase D (`registerDomEvent` → `DisposableStore#addEventListener` /
`useEventListener`). No further work here; listed so this plan does not re-propose it.

---

## 4. Workstreams, ranked by (lines deleted × confidence) ÷ risk

### R1 — Make dead-code detection real, then delete

**Evidence:** `knip` runs but has no config: 34 "unused files" include Electron
entry points; 181/148 export counts cannot be trusted. Three files and one dep are
verified dead regardless (§2.1.4).

**Work:** add `knip.json` with correct entries (`apps/desktop/src/main/index.ts`,
`preload/index.ts`, `renderer/main.tsx`, `vitest` setups, `plugins/*/ui`), wire
`bun run deadcode` into CI as a report, then delete what it proves.

**Deletes:** 3 files + 1 dep immediately; **[INFERENCE]** 60–120 exports/types once
the config is honest.

**Risk:** low — config only. **Gate:** `knip` exits 0 on a clean tree; deletions
verified by `tsc` + full suite.

### R2 — One overlay host (`OverlayHost` + `useOverlay`)

**Evidence:** 7 stores whose only job is `isOpen` (`export`, `settings`, `tasks`,
`templates`, `settings/useLiveThemePreview`, search switcher, context menu);
`app-shell/Overlays.tsx` is 10.2 KB mounting eight lazies with hand-wired props.

**Design (VS Code §3.1 shape, React-ified):**

```ts
// app-shell/overlays/registry.ts
registerOverlay(name, { component, load: () => import(...), props?: (payload) => object });
// any feature:
const { open, close } = useOverlay("template-picker", payload);
```

One host renders the top of a LIFO stack, one Escape scope (`useKeybindingScope`,
isolate), one focus restore. Feature stores keep only the state the overlay *edits*.

**Deletes:** 7 `isOpen` fields + their actions, most of `Overlays.tsx`'s prop
plumbing. **[INFERENCE]** ~250–400 lines.

**Risk:** **medium-high** — touches boot and chunk splitting (ADR-081). Do it last,
with a TTI probe.

### R3 — `PickerModal` + `useListKeyboardNav`

**Evidence:** `NotePickerModal` (162 lines) and `AssetPickerModal` (240 lines) sit
in the same feature and repeat the same skeleton: `Dialog` → `SearchInput` →
filtered list → `selectedIndex` state → `handleKeyDown` (Arrow/Enter/Escape) →
row highlight. `ThemePickerModal` repeats the shell a third time.

```ts
useListKeyboardNav<T>({ items, onSelect, onEscape }): { selectedIndex, setSelectedIndex }
```

**Deletes:** the duplicated keynav and shell in 2–3 files; `[INFERENCE]` ~200 lines.

**Risk:** **low** — feature-local, no boot impact. Best value-per-risk item.

### R4 — Two missing primitives: `SearchInput`, `Spinner`

**Evidence:** 7 search-input shapes, 5 spinner blobs, 0 shared primitive for either.

**Design:** `packages/ui`, props only (`value/onChange/placeholder/loading/onClear`;
`size/label`). 2 files, ~60 lines total.

**Deletes:** ~7 and ~5 inline copies. **Risk:** very low. **Gate:** visual check per
surface (these are the only user-visible changes in the plan).

### R5 — Context menus as data

**Evidence:** three builders (`FileTreeContextMenu` in `packages/ui`, plus canvas
and graph).

**Design:** `MenuItem[]` → one renderer on top of the existing `context-menu`
primitive; builders become pure functions returning items.

**Risk:** low-medium (entry shapes differ). **Deletes:** ~2 builder shells.

### R6 — Duplicate helper sweep

**Evidence:** `escapeHtml` defined twice; path normalization re-implemented inside
`refreshTree.ts` and `assetIPC.ts` while `packages/utils/src/paths.ts` exists;
fuzzy match re-implemented in the canvas pickers.

**Rule:** bridge to `packages/utils`; the existing `basalt/no-adhoc-path-parsing`
rule already covers one third of this.

**Risk:** low. **Value:** small per site, but it is the category that keeps regrowing.

---

## 5. Explicit non-goals (measured, then rejected)

| Proposal | Why not |
| --- | --- |
| `useAsyncResource<T>()` generic loader hook | 5 candidate sites, all structurally different (store action vs hook vs pure flow; cancellation and refresh vary). The hook would be six lines with a config object per caller |
| DRY the 8× identical centring `className` | `EmptyState` already exists with 5 consumers; the repeats are local layout inside unrelated components. Extracting a "centred box" primitive hides layout |
| Unify backlink resolution (`useBacklinkMentions` vs `vault/lib/links`) | Different semantics: mentions scanning the active document vs link resolution over the tree. Merging would need a mode flag, which is worse than two functions |
| Merge the `*Modal.tsx` components into one parameterised modal | Each owns real domain behaviour (settings tree, vault switch, recovery). Only their *shells* are shared — that is R2's job, not a mega-component |
| Rewrite lists onto a generic `DataList` | 20+ list sites with different virtualization heights, DnD, and row semantics. VS Code's `ListWidget` is ~3,000 lines and took years; the win here is `useListKeyboardNav` (R3), not a widget |

---

## 6. Sequencing and gates

| Step | Work | Gate |
| --- | --- | --- |
| 1 | R1 knip config + delete the 4 verified items | `bun run deadcode` clean; `lint` + `tsc` + full suite |
| 2 | R4 primitives | visual check on each replaced surface |
| 3 | R3 picker consolidation | canvas picker opens/selects/escapes identically (manual) |
| 5 | R5 menus as data | context menus on file tree, canvas, graph |
| 6 | R2 overlay host | **TTI probe** (before/after) + Escape/focus behaviour per overlay |

Ordering rationale: cheapest-and-certain first (R1, R4, R3), boot-touching last (R2).
Each step is one commit and must leave `lint`, `tsc`, the full suite, and the file
budget green.

---

## 7. Success criteria

Not "the code looks cleaner". These:

- `knip`: 0 unused files, 0 unused exports, 0 unused deps (configured, CI-enforced).
- Renderer non-test line count: **57,074 → under 55,000** without losing a feature.
- `isOpen: boolean` in stores: **7 → 0** (all through the overlay host).
- Distinct DOM-listener registration sites: unchanged (Phase D) — asserted so this
  phase cannot regress it.
- No new abstraction merged without a measured count of ≥3 real sites behind it.

---

## 8. Open questions

1. **R2 timing** — do the overlay host now (deletes the most lines) or after Phase A's
   context split (less rework)? It touches boot either way.
2. **`knip` in CI** — report-only or blocking? Report-only rots; blocking needs the
   entry config right first, and the example plugins will need ignoring.
3. **How far to go on lists?** R3 is a clear win; a shared row-rendering component
   across explorer/backlinks/tags/assets is a bigger design question (row semantics
   differ more than they look).
4. **Which R-item is worth dropping** if you want a smaller diff this round — my vote:
   R5 (menus), because it is the least measurable of the five.

---

## 9. Outcome so far (measured)

| Signal | Before | After | Notes |
| --- | --- | --- | --- |
| `knip` unused files | 34 (unconfigured) | **3** | remaining 3 are the Rust addon entry chain knip cannot follow |
| `knip` unused exports | 177 | **22** | 146 specifiers trimmed, 63 blocks deleted, 142 de-exported |
| `knip` unused types | 145 | **11** | |
| Renderer non-test files | 473 | **472** | 2 deleted, 1 spinner added |
| Renderer non-test lines | 57,074 | **56,973** | net −101 despite ~200 lines of new tested primitives |

The line target in §7 (<55,000) is **not met**, and cannot be by R1/R3/R4:
those were surface and duplication fixes. The two items that actually delete
hundreds of lines are R2 (overlay host) and the remaining unreferenced
declarations, and R2 is gated on a TTI probe.

### Status per workstream

| Item | Status |
| --- | --- |
| R1 detector + deletions | **done** — `knip.json`, 3 files, 1 dep, 269 dead specifiers/blocks/declarations |
| R3 `useListKeyboardNav` | **done (logic half)** — hook + 5 tests, both pickers migrated |
| R3 `PickerModal` shell | **not done** — visual merge of two dialogs, needs eyes on the surfaces |
| R4 `Spinner` | **done** — 3 identical ring spinners |
| R4 `SearchInput` | **rejected** — 6 boxes differ by height/background/border/icon offset; a primitive would be overridden by every caller |
| R5 menus as data | **not done** — least measurable item; still the one I would drop |
| R6 helper sweep | **rejected** — `escapeHtml` exists once; `normalizePath` has different semantics than the call sites |
| R2 overlay host | **deferred** — touches boot; needs a before/after TTI probe |

Remaining unreferenced declarations (34 at time of writing, 22 exports + 11 types
after the trim) need a per-symbol decision, not a rule: each is either dead code to
delete or an API we intend to keep. That is the next cheap pass if the line count
still matters.
