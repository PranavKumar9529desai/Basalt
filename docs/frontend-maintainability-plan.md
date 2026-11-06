# Frontend Maintainability Plan — Diagnosis, Research, Remediation

Status: **proposal, unexecuted.** Nothing in this document has been implemented.
Scope: `apps/desktop/src/renderer/**` (623 files, 76,981 lines). `packages/` and
`crates/` are read-only references except for one additive change in
`packages/utils` (§6.2).

Audience: reviewer / advisor agent. Every factual claim below was measured in
this repository on 2026-11-06; the command that produced it is stated or
reproducible from the named file and line. Claims that are inference are marked
**[INFERENCE]**.

---

## 1. The complaint being addressed

Verbatim from the maintainer:

> "We have a good enough architecture of packages imported into features and no
> cross-imports, but it is not a super-good maintainable codebase, especially in
> the frontend. All the entry points — `main.tsx`, `index.tsx`, the workspace
> shell files — look ugly as hell. The code is written in such a way that it
> feels like a random listening event going on. It is not structured, the data
> flow pattern cannot be seen clearly. I want a clear file convention strictly
> followed with no exceptions, abstractions that are reused instead of
> spaghetti, and frontend best practices applied to the code mentality."

Three distinct failures are bundled there, and they need separate treatment:

1. **Structural** — entry points mix boot, instrumentation, state assembly, and
   rendering.
2. **Data flow** — no single, nameable mechanism by which a fact reaches a
   consumer.
3. **Enforcement** — the conventions exist as prose but are not machine-checked,
   so the codebase is congruent with them only by luck.

---

## 2. Measured evidence

### 2.1 What is healthy (do not "fix" these)

| Fact | Measurement |
|---|---|
| Layer rules are machine-enforced and **green** | `bun run lint` → `oxlint && gen-ipc --check && check-tokens`, 1.49 s, no findings. 11 `basalt/*` oxlint rules active |
| Every feature has a barrel | 17/17 `features/*/index.ts` exist |
| No cross-feature imports | enforced by `basalt/no-cross-feature-imports` |
| Store discipline | 17 features, ≤2 store modules each; only `tabs` and `editor` use a `store/` directory |
| Lifecycle primitives exist and match VS Code | `packages/utils/src/disposable.ts` (`DisposableStore`, `useDisposables`), `event.ts` (`Emitter`, `Event<T>`) |

**Conclusion:** the primitives are not the problem. Inventing new ones is not the
fix.

### 2.2 What is broken

**(a) Entry chain is three hops but has no seam.**

`routes/index.tsx:39-74` (loader) → `app-shell/WorkspaceShell.tsx:26-121` →
`app-shell/WorkspaceLayout.tsx:70-358`.

`WorkspaceLayout.tsx` is 358 lines performing five unrelated jobs: tree
ownership (`:85`), TTI/RAF profiling (`:75-79`, driven from `WorkspaceShell:36-79`),
`ws` assembly (`:100-139`), view dispatch closures (`:183-301`), chrome
composition (`:307-357`).

**(b) `ws` is a spread, not a data flow.** `WorkspaceLayout.tsx:113-139`:

```ts
const ws = useMemo(() => ({
  ...tree,
  ...workspace,
  vaultPath,
  get activeNote() { return useActiveNoteStore.getState().activeNote; },
  get activeNoteTab() { /* reads two stores during render */ },
}), [tree, workspace, vaultPath]);
```

Field presence is determined by spread order. Getter properties read
`getState()` during render: untracked, unsubscribed, and reactive only by
accident of a neighbouring store change. The result satisfies
`shared/workspaceShellState.ts` (60 lines, 8 unrelated concerns).

**(c) Five parallel change-propagation mechanisms.** A single file,
`shared/useViewServices.ts`, uses four of them:

| Mechanism | Shape | Site |
|---|---|---|
| zustand `subscribe` + version counter | coarse polling | `:107` (`persistVersion`), `:163`, `:205` |
| `appEventBridge` | string topics | `:187` (`"vault:files-changed"`) |
| `commandService` | string command ids | `WorkspaceLayout:223` |
| `editorControllerRegistry` | singleton registry | `shared/useWorkspace.ts:186` |
| direct `getState()` | untracked read | 20+ sites |

`persistVersion` is the diagnostic tell: a monotonic scalar standing in for events.

**(d) Barrels execute code on import.** `shared/index.ts:1,2,9` and
`features/{search,settings,canvas,bookmarks}/index.ts` each begin with a bare
`import "./lib/commands"`. Type-importing a barrel therefore registers global
commands. Boot order is emergent; test isolation is broken; "which commands
exist" is not greppable.

**(e) `shared/` has no taxonomy.** 84 files total; **44 sit flat in the root**
(28 non-test), mixing hooks (`useWorkspace`), services (`clipboardService`),
stores (`vaultUiStore`), pure functions (`openEntry`), and components
(`LeafHeader`), across only 6 subdirectories. `features/` has a convention;
`shared/` does not.

**(f) Framework idioms are re-implemented per file.** Measured:

| | Occurrences | Files |
|---|---|---|
| Raw `addEventListener`/`removeEventListener` | 49 | 12 |
| `useDisposables` / `DisposableStore` | 8 | 4 |
| Files containing the string `"Escape"` | 27 (3 are comment-only) | — |
| `window.addEventListener("keydown")` | 8 occurrences | 7 files |
| `useEffect` in app code | 126 | — |

**(g) Duplicated state — one fact, three owners.** Pinned commands exist in
`packages/commands/src/pinned.ts` (canonical, `useSyncExternalStore` + emitter),
`features/editor/lib/workspacePins.ts` (persistence adapter), **and**
`shared/useWorkspaceToggleStore.ts` (a mirror). The mirror is written twice per
pin change and read by nobody: `useWorkspaceToggle` has **zero callers**.

**(h) Naming is per-author, not conventional.** `features/editor/store/`
(directory) vs `features/vault/store.ts` (file); `canvas/{nodes,edges}/`,
`templates/periodic/`, `drawing/transclusion/` at feature root;
`graph/hooks/use-graph-engine/bindEvents.ts` beside `vault/hooks/useVaultMutations.ts`.

**(i) File budgets are exceeded against the repo's own rules.** Non-test files
above 500 lines: `editor/lib/controller/controller.ts` 1450,
`shared/commands/editorCommands.tsx` 852, `graph/lib/interactions.ts` 609,
`shared/commands/devBenchmarks.ts` 586, `search/components/SearchModal.tsx` 507.

**(j) Lint gaps.** `basalt/no-deep-feature-imports` uses a hardcoded directory
regex (`FEATURE_INTERNAL_DIRS`) that omits `templates/periodic/` and
`drawing/transclusion/`, so those are reachable from outside today.

---

## 3. Research: what world-class codebases do

Five references were examined because each owns one of the failures above.
Quoted code is verbatim from the source.

### 3.1 React 19.2 — `useEffectEvent` for listeners

Source: https://react.dev/reference/react/useEffectEvent

> "When you set up an event listener in an Effect, you often need to read the
> latest values from render in the callback. Without `useEffectEvent`, you would
> need to include the values in your dependencies, causing the listener to be
> removed and re-added on every change."

```js
const onMove = useEffectEvent((e) => { if (canMove) setPosition(...) });
useEffect(() => {
  window.addEventListener('pointermove', onMove);
  return () => window.removeEventListener('pointermove', onMove);
}, []);
```

**Local availability:** React runtime `19.2.4` (verified via
`require('react').version`); `useEffectEvent` is a function at runtime.

**Blocker:** `@types/react` is pinned `19.1.8` (root `package.json:56` and
catalog line 66) and contains only `experimental_useEffectEvent`
(`node_modules/@types/react/experimental.d.ts:112`). Stable typing requires a
catalog bump to `^19.2`.

### 3.2 Obsidian — `Component.registerDomEvent`

Source: local recovered bundle,
`/home/pranav/Projects/obsidian-bundle-recovered/recovered/inputs/bundle.js`.

```js
registerDomEvent = function (e, t, n, i) {
  e.addEventListener(t, n, i),
  this.register(function () { return e.removeEventListener(t, n, i) });
}
```

Every listener in Obsidian goes through a registering API; there is no
unregistered path. Outside-press dismissal is done inline with a containment
check (same file):

```js
registerDomEvent(i, "mousedown", function (e) {
  n.parentEl?.contains(e.targetNode) || n.handleClickOutside(e)
});
```

**Equivalent already present in Basalt:** `DisposableStore.addEventListener`
exists in `packages/utils/src/disposable.ts` and returns an unsubscribe
function. **Difference:** nothing forces its use — 49 raw `addEventListener`
occurrences across 12 files versus 8 usages of the primitives across 4 files.

### 3.3 Base UI — dismissal is a component concern

Source: installed `node_modules/@base-ui/react@1.2.0`.

- `floating-ui-react/index.d.ts:8` → `export { useDismiss } from "./hooks/useDismiss.js"`
- `floating-ui-react/hooks/useDismiss.d.ts` → `useDismiss(context: FloatingRootContext | FloatingContext, props?: UseDismissProps): ElementProps`
- `useDismiss.js:89-116` implements Escape with nested-layer bubbling:
  `if (!escapeKeyBubbles) { /* walk FloatingTree children; ignore if a child layer is open */ }`

`packages/ui/package.json` already depends on `@base-ui/react` (catalog `^1.2.0`),
and **14 of 20** `packages/ui/src/components/ui/*` primitives are Base UI
(`accordion, button, checkbox, context-menu, dialog, dropdown-menu, input,
popover, select, separator, slider, switch, tabs, tooltip`); only
`scroll-area` remains Radix.

**Consequence:** writing a general-purpose `useDismiss` in Basalt would be a
shadow implementation of an API already installed and already mandated by
`basalt/no-base-ui-imports-in-apps`. Dismissal correctness (escape precedence in
nested layers, touch vs mouse press semantics, scroll-ancestor dismissal) is
owned upstream.

### 3.4 VS Code — contribution registry and lifecycle phases

Source: `microsoft/vscode/src/vs/workbench/common/contributions.ts` and
`src/vs/workbench/contrib/scm/browser/scm.contribution.ts`.

```ts
export const enum WorkbenchPhase {
  BlockStartup = LifecyclePhase.Starting,
  BlockRestore = LifecyclePhase.Ready,
  AfterRestored = LifecyclePhase.Restored,
  Eventually    = LifecyclePhase.Eventually,
}

registerWorkbenchContribution2(SCMWorkingSetController.ID, SCMWorkingSetController, WorkbenchPhase.AfterRestored);
```

`scm.contribution.ts` *does* execute registrations at module scope — VS Code does
**not** avoid side effects. It confines them to files named `*.contribution.ts`
and imports those from one central manifest, making the live set of
contributions deterministic, greppable, and ordered by explicit lifecycle phase.

**Basalt equivalent today:** four ad-hoc deferral mechanisms —
`app-shell/deferred.ts#scheduleDeferredPreloads`, the `mountOverlays` boolean
(`WorkspaceLayout:79-82`), `tab.isDeferred` + `DeferredView`, and scattered
`lazy()`. Plus five barrels with side-effect imports.

### 3.5 Zustand — selectors, not `getState()` in render

Source: zustand v5 selector guidance
(https://github.com/pmndrs/zustand/discussions/2867); `useShallow` reference.

`getState()` during render is a non-reactive read; a stale value renders and the
component does not re-render when it changes. Basalt already uses the correct
pattern in one place (`WorkspaceLayout:148`, `useShallow((s) => bandEdgePaneIds(s.root))`),
which proves the pattern is in-house — it is simply not universal.

---

## 4. Locked decisions

| # | Decision | Rationale |
|---|---|---|
| L1 | `shared/useWorkspaceToggleStore.ts` is **deleted**, not relocated | Third copy of pinned commands; `useWorkspaceToggle` has zero callers; moving it into `features/tabs` would create `feature → shared` (see §2.2g) |
| L2 | `shared/vaultUiStore.ts` **moves** into `features/vault` | It imports `../features/vault` today, so the move *removes* an upward edge |
| L3 | New hooks live in `packages/utils/src/` | `useDisposables` already lives there (`packages/utils/src/disposable.ts:176`); package already has `react` peer dep, `jsx: react-jsx`, `lib: ["ES2022","DOM","DOM.Iterable"]` |
| L4 | `max-file-lines` threshold **500**, debt ledger only shrinks | 5 non-test files exceed it (§2.2i) |
| L5 | `shared/` reorganised into subfolders **in this phase** | Keeps later phases working against final paths |
| L6 | Delivered as **one commit** | Maintainer runs a review agent per commit |
| L7 | **Clean cutover, no shims** | AGENTS.md delivery contract |
| L8 | No new general dismissal hook; migrate onto Base UI primitives | §3.3 |

---

## 5. The thesis

The codebase does not lack primitives; it lacks **one sanctioned path plus a rule
that makes every other path fail**. Evidence: `DisposableStore`,
`Emitter`, `Throttler`, `RunOnceScheduler`, `Cancellation` all exist and mirror
VS Code's `base/common/lifecycle.ts`, yet listener sites use raw
`addEventListener` 49 times against 8 uses of the primitives, and 5 barrels
execute registrations on import.

Therefore Phase D is **stdlib + linter**, not new architecture. Architecture
starts in Phase A.

**Caveat after review (§11 R-15):** the thesis is right about *enforcement* and
overstated about *structure*. The reviewer's stronger point is that the
maintainer's "random listening events" complaint is mostly the
four-propagation-mechanisms problem, which is Phase A/B work — Phase D prevents
that work from regressing, it does not fix it. Two of the six rules
(`no-side-effects-in-barrels`, deep-import inversion) also turned out to depend on
structural changes, which is why D5a exists.

---

## 6. Phase D — detailed plan

### 6.1 Scope fence

In scope: primitives, path/organisation moves, listener migration, lint rules, docs.
Out of scope: `WorkspaceLayout`, `useWorkspace`, the loader, the tab store, any
rendering behaviour. **If D changes what a click does, D is wrong.**

*Exception (added after review):* a file named here as out of scope is in scope
for the *minimum* edit needed to satisfy a rule added in this phase. R2 named
`WorkspaceLayout:118-132` as its target, so leaving the file untouched would have
meant allowlisting the rule's raison d'être. The edits stay mechanically
equivalent: a getter read becomes a subscription, dead fields are deleted.

### 6.2 Step D1 — primitives

New files in `packages/utils/src/`, exported from `packages/utils/src/index.ts`:

**`eventListener.ts`**

```ts
export function useEventListener<T extends EventTarget>(
  target: T | null | undefined,
  type: string,
  handler: (e: Event) => void,
  options?: { enabled?: boolean; capture?: boolean; passive?: boolean },
): void
```

- `handler` wrapped in `useEffectEvent` (React 19.2), so inline arrows do not
  resubscribe; identity churn is the bug being fixed.
- The effect **returns the unsubscribe function directly** — do not route through
  `useDisposables()`. `DisposableStore` buys nothing here (`useEffect` teardown
  already runs on dependency change and unmount) and adds a StrictMode question
  that does not need to exist (§11 item R-4).
- Resubscribes only when `target`, `type`, `enabled`, `capture`, or `passive` change.
- `target == null`, or `enabled: false` → no-op. No non-null assertions.

**`escapeKey.ts` / `clickOutside.ts` are CANCELLED as general-purpose hooks.**
Measured after review: 22 of the 27 renderer files containing `"Escape"` handle it
as an inline `onKeyDown` prop on a focused input (`InlineTitle.tsx:162-170`,
`AddCardInput.tsx:54-58`, etc.). Those are local React handlers doing exactly the
right thing; converting them to a window listener would make them fire when the
input is not focused. Only 5 of the 27 contain `addEventListener` at all.

Replacement primitives, both narrow:

- **`useKeybindingScope(bindings, { name, isolate })`** in `packages/keybindings`
  — wraps the already-existing `keybindingService.pushScope(scope?, name?, isolate)`
  (`keybinding-service.ts:206`) and `scope.register(...)`. Escape-for-a-layer is a
  *scoped keybinding*, not a new global listener. `isolate: true` gives nested-layer
  precedence for free, which a hand-rolled window listener cannot.
- **`startPointerSession(e, { onMove, onUp, onCancel })`** in `packages/utils`
  (§11 item R-6): synchronous listener attachment from `onPointerDown`, so no
  events are dropped between `pointerdown` and React's next commit.

Header of `packages/utils/src/index.ts:3` changes from
"Backend-free, DOM-free, and React-component-free" to an accurate description —
it is already false (`useDisposables` is a React hook, §L3).

**Test environment caveat:** `packages/utils/vitest.config.ts` runs
`environment: "node"` with `include: ["src/**/*.test.ts"]`. DOM-hook tests need a
per-file `// @vitest-environment jsdom` pragma.

**Dependency decision (resolved):** bump the `@types/react` catalog to `^19.2`.
The claimed peer conflict does not exist — `@base-ui/react` declares
`"@types/react": "^17 || ^18 || ^19"` (`package.json` peerDependencies), so 19.2
satisfies it. The alternative (`useStableCallback` from `@base-ui/utils`) is
worse: `@base-ui/utils` is **not** a direct dependency of any workspace package,
so it would add an MUI-internals dependency to a "pure utils" package.

### 6.3 Step D2 — `shared/` taxonomy

| Subfolder | Contents |
|---|---|
| `session/` (exists) | `bootstrapSession`, `vaultSwitch` |
| `events/` (exists) | `AppEventBridge`, `useAppEvent` |
| `actions/` | `workspaceActions`, `openEntry`, `deletedFilePurge`, `quitFlush`, `activeEditor` |
| `services/` | `clipboardService`, `workspaceService` |
| `hooks/` | `useWorkspace`, `useViewServices`, `useShellCommands`, `usePluginBridge`, `useBacklinkPanel`, `useBacklinkMentions`, `useCalendar`, `usePeriodicNotes`, `usePreviewDeps`, `useDebouncedDocument`, `workspaceShellHooks`, `workspacePersistence` |
| `components/` | `LeafHeader`, `LeafHeaderTitle`, `PluginIframeLeaf`, `PluginLeafHost`, `CommunityPluginProvider` |
| `types/` | `workspaceShellState` |
| unchanged | `commands/`, `gestures/`, `file-dnd/`, `benchmarks/` |

Tests move with subjects. Cost: import-path rewrites in ~40 files; zero behaviour
change.

### 6.4 Step D3 — state decisions (L1, L2)

Delete `shared/useWorkspaceToggleStore.ts` + its test; drop
`bootstrapSession.ts:37-41`; drop the barrel export at `shared/index.ts:42`;
retarget `bootstrapSession.test.ts:87-111` to `getPinnedCommands()`.
Move `vaultUiStore.ts` → `features/vault/store/vaultUi.ts`, updating 6 readers.

### 6.5 Step D4 — listener migration (8 files, not 27)

Measured classification of every renderer file containing `"Escape"`:

| Class | Count | Action |
|---|---|---|
| Inline `onKeyDown` prop on a focused input | **22** | **No change.** `InlineTitle.tsx:162-170`, `AddCardInput.tsx:54-58`, `BookmarkItemRow`, `BookmarkTree`, `CanvasCardEditor`, `LinkNode`, `CommandPalette`, `useCommandPaletteSteps`, `AddLane`, `Card`, `ColumnHeader`, `QuickSwitcher`, `SearchModal`, `SettingFontPicker`, `SettingsSearch`, `Picker`, `TagsView:362`, `LeafHeaderTitle`, `SettingsModal`, `ThemePickerModal`, `useLiveThemePreview`, `FileTree` (last 3 comment-only) |
| `addEventListener` present | **5** | migrate (below) |
| Keydown listener, no `"Escape"` literal | **3** | migrate (below) |

**Actual migration set (8 files):**

| File | Listeners | Target |
|---|---|---|
| `editor/lib/popover/manager.ts` | 6 | the real one: CM6 popover lifecycle. Route dismissal through Base UI `Popover`/`useDismiss` semantics, not a window listener |
| `tabs/hooks/useTabDnD.ts` | 9 | `startPointerSession` (synchronous attach) |
| `tabs/hooks/useDockDnd.ts` | 6 | `startPointerSession` |
| `shared/file-dnd/useFileDrag.tsx` | 7 | `startPointerSession` |
| `canvas/hooks/useCanvasKeyboard.ts` | 2 | `useKeybindingScope` with `isolate` while canvas focused |
| `graph/hooks/use-graph-engine/bindEvents.ts` | 1 + canvas/wheel/mouse | stays raw (WebGL surface, see R3 allowlist) |
| `calendar/components/EventCalendarView.tsx` | 1 | `useKeybindingScope` |
| `settings/sections/HotkeysSection.tsx` | 1 | key *recorder*: local listener on the focused input, capture-phase preserved |

Two sites outside the renderer are in scope for the same change:
`packages/ui/src/components/file-tree/InlineEditInput.tsx:59` and
`packages/ui/src/components/theme-preview/useThemePickerNavigation.ts:137`.

**Why the drag hooks cannot use declarative `{ enabled }` React state** (§11 item
R-6): their listeners attach synchronously inside `onPointerDown`. A hook driven
by `setIsDragging(true)` only attaches on the next commit, dropping every pointer
event in between and breaking threshold and capture. Hence `startPointerSession`.

**Risk:** escape precedence in nested layers. A window-level Escape handler gets
no coordination: with `SettingsModal` open and `SettingFontPicker` layered inside
it, both fire unless one calls `stopImmediatePropagation`. This is why the
replacement is `useKeybindingScope(..., { isolate: true })` and Base UI
components — both maintain a layer stack — rather than a bare listener.

### 6.6 Step D5 — lint rules

All in `oxlint-plugins/basalt-architecture.mjs`, registered in `.oxlintrc.json`.
Five are `error`; `max-file-lines` is `warn` with its shrink-only invariant enforced
by a separate script (§11 R-5).

| Rule | Detects | Constraint discovered in review |
|---|---|---|
| `no-side-effects-in-barrels` | bare `import "x"` in `**/index.ts`, `routes/**`; permitted only in `**/*.contribution.ts` | **Cannot be `error` unless this phase also moves the 5 barrels' command imports** (`shared/index.ts:1,2,9`; `features/{search,settings,canvas,bookmarks}/index.ts:1`) into contribution modules. That work is now in scope as D5a — see §11 R-1. Exempt `*.css` imports |
| `no-getstate-in-getter` | object/class getter whose body calls `.getState()` | Hyper-narrow: matches `WorkspaceLayout:118-132` but misses the arrow-property equivalent already in the same file (`:173-175`, `:348-350`). Add arrow-property detection; scope the rule to `apps/desktop/src/renderer/**` so legitimate lazy getters outside it are unaffected |
| `no-getstate-in-memo` | `getState()` inside a **`useMemo` callback only** | **`useCallback` must be excluded.** `getState()` inside a `useCallback` is the zustand-recommended pattern and is used correctly in `Overlays.tsx:180,191,199,207` and `PaneTopBar.tsx:63`. Including `useCallback` would flag correct code across the app and guarantee the rule gets disabled |
| `no-unregistered-listeners` | `addEventListener` outside `packages/utils/`, `packages/ui/`, and an allowlist | Allowlist must cover non-DOM targets: WebGL canvas (`graph/.../bindEvents.ts`), `window` `message` for plugin iframes (`PluginIframeLeaf.tsx:183`), workers, and CM6 content DOM. Misses `window.onkeydown = …` assignments — accepted |
| `max-file-lines` (500) | renderer, tests excluded | **`warn`, not `error`, and no "shrink-only" assertion inside the rule.** An oxlint JS plugin sees one file at a time (`context.filename` + that file's AST), so it cannot verify that a ledger entry still exists. Shrink-only is enforced by a separate repo script (`scripts/check-file-budget.mjs`), run from `bun run lint` |
| deep-import inversion | any `features/<f>/<dir>/` from outside the feature, except `types.ts` | **Must exempt dynamic `import()`** (`ImportExpression`). `app-shell/Overlays.tsx:47-57`, `registrations.ts`, `deferred.ts` deliberately deep-import components so a lazy chunk cannot pull a feature barrel into the entry bundle (ADR-081). Current rule only visits `ImportDeclaration`/`Export*`, which is why those sites pass today; the inverted rule must preserve exactly that exemption |

Deliberately **not** written: a general "no `getState()` in render" rule. oxlint
cannot distinguish a render body from a callback, and a rule with that
false-positive rate gets disabled within a week.

Ledger pinning note: `shared/commands/editorCommands.tsx` was 724 lines when the
plan was drafted and is **852** as of the audit (file modified 15:12 today,
20,827 → 24,049 bytes). Ledger entries must be pinned to the sizes measured at
implementation time (§2.2i), not to the numbers in an earlier draft — otherwise
the "may only shrink" invariant starts life already violated.

### 6.7 Step D6 — docs

`CONVENTIONS.md`: file-naming table (a file is named after the single thing it
exports — `useWorkspaceToggleStore.ts` exporting `useWorkspaceToggle` was the
violation), `shared/` taxonomy, "where does a listener go", rule map §2.6
extended. `AGENTS.md`: correct the `useDisposables` location (says `@workspace/ui`
`src/lib/disposable.ts`; actually `@workspace/utils`), and list the new rules.

### 6.8 Commit strategy

One commit (L6). Internal execution order: D1 → D2 → D3 → D5a (barrel/contribution
split, pulled forward by §11 R-1) → D4 → D5 → D6, so each step is individually
verifiable before the next and the `no-side-effects-in-barrels` rule only turns on
after the barrels are already pure.

---

## 7. Later phases (outline only — for arc completeness)

| Phase | Content | Why it's after D |
|---|---|---|
| **A** | Replace `ws` spread+getters with typed `VaultContext`/`WorkspaceContext`/`ServicesContext`; shrink `WorkspaceLayout` to composition; split `controller.ts` | Highest behavioural risk; needs D's rules as guardrails |
| **B** | One change-propagation rule: typed event contract (built on `Emitter<T>`, §3.4 upstream), delete `persistVersion` polling, document "fact → mechanism" | Depends on A's seams |
| **C** | Contributions manifest + lifecycle phases (VS Code shape, §3.4); loader becomes fetch+decode only; barrels become pure | Touches boot/TTI; needs its own probe |

A3-equivalent (contributions manifest) was considered for D and **excluded**: it
touches boot, so bundling it with a mechanical listener sweep would make a single
probe unable to attribute a regression.

*Amended after review:* R-1 proved that `no-side-effects-in-barrels` cannot be
`error` while the barrels still register, so the barrel split **and its manifest**
moved into D as step D5a. A split without a manifest would leave the commands
registered nowhere, so the two are one change, not two phases.

---

## 8. Verification protocol

Per AGENTS.md "Behavioral Probe Contract" — compilation alone is not evidence.

1. `bun run lint` — green **with all six rules set to `error`**. This is the
   proof the migration is complete, not "mostly".
2. `cd apps/desktop && bunx tsc --noEmit` — clean.
3. `bun run test` — existing suites green. No new wiring tests; two new unit
   tests only for the hooks (jsdom), justified by real edge cases: `enabled`
   toggling mid-flight, handler identity churn, `defaultPrevented` suppression,
   outside-press containment.
4. `bun run dev`, then in the running app: Escape on command palette, quick
   switcher, search modal, settings modal, template picker, kanban card editor,
   bookmark row, canvas link node; drag a tab and press Escape; drag a file from
   the explorer and press Escape; trigger the calendar shortcut; record a hotkey
   in settings.
5. Pin a command, restart the app, confirm it is still pinned (proves the
   toggle-store deletion lost nothing).

---

## 9. Risks and costs

| Risk | Severity | Mitigation |
|---|---|---|
| Path rewrites break a lazy `import()` string that lint and tsc cannot see | medium | Boot the app and open every leaf type once |
| `useDismiss`-style behaviour drift in the 8 migrated files | medium | Preserve handler order and `stopPropagation` per site; probe each surface |
| `@types/react` bump surfaces unrelated type errors | medium | They are real divergences; fix them (the peer range admits 19.2 — §11 R-10) |
| `max-file-lines` makes `controller.ts` (1450) visible every lint run | low, intended | It is Phase A debt; the ledger may only shrink |
| Large mechanical diff (~40 files) | low | One commit, no behaviour change; path-only diff |

**Performance note:** D is neutral-to-positive. `useEventListener` stops listener
re-subscription on every render at 8 sites; deleting the toggle store removes a
`triggerWorkspaceSave()` call from every pin toggle. No TTI-affecting change,
except that the `shared/` move must not accidentally convert a lazy import into a
static one — that is checked in step 4 of §8.

---

## 10. Questions for the reviewer

1. `@types/react` catalog bump to `^19.2` for typed `useEffectEvent` — or use
   Base UI's `useStableCallback` and avoid the bump?
2. Is the Group A split right — migrate to Base UI components (larger diff,
   correct nested-layer semantics upstream) or only to `useEscapeKey` (smaller
   diff, keeps hand-rolled popovers)?
3. Is `max-file-lines` at 500 with a 5-entry ledger the right pressure, or should
   the rule stay warn-only until Phase A splits `controller.ts`?
4. Is deleting `shared/useWorkspaceToggleStore.ts` (L1) correct, or does an
   unpublished caller exist outside `apps/desktop/src/renderer`?
5. Does anything in `packages/ui` or `packages/views` need `useEscapeKey` /
   `useClickOutside`, which would argue for placing them in `packages/ui`
   instead of `packages/utils` (L3)? **Evidence that it does:**
   `packages/ui/src/components/file-tree/InlineEditInput.tsx:59` and
   `packages/ui/src/components/theme-preview/useThemePickerNavigation.ts:137`
   both hand-roll Escape today, so `packages/ui` already has this need and would
   consume the primitive from `packages/utils` (a dependency that already exists:
   `packages/ui/package.json` lists `@workspace/utils`).

---

## 11. Advisor review outcome

An independent reviewer (`PlanAdvisor`) audited this plan and a separate verifier
re-measured its numbers. Both were read-only. This section records what was
accepted, what was rejected **with the evidence that rejects it**, and how the
plan changed as a result. Items are numbered so §6 can reference them.

### 11.1 Accepted — plan corrected

| Id | Finding | Effect on plan |
|---|---|---|
| R-1 | `no-side-effects-in-barrels` cannot be `error` while 5 barrels still execute command registrations, yet the barrel/contribution split was deferred to a later phase — a genuine self-contradiction | New step **D5a**: move the 5 barrels' registrations into `*.contribution.ts` modules inside this phase; the rule becomes enableable |
| R-2 | `no-getstate-in-memo` including `useCallback` would flag the officially recommended zustand pattern across the app (`Overlays.tsx:180,191,199,207`, `PaneTopBar.tsx:63`) | Rule narrowed to `useMemo` only |
| R-3 | `no-getstate-in-getter` misses the arrow-property form that also exists in the same file (`WorkspaceLayout:173-175`, `:348-350`) and flags legitimate lazy getters elsewhere | Add arrow-property detection; scope rule to the renderer |
| R-5 | `max-file-lines` cannot enforce a cross-file "shrink-only" ledger: an oxlint JS plugin receives one file's AST per invocation | Rule becomes `warn`; shrink-only moves to `scripts/check-file-budget.mjs` |
| R-6 | Drag hooks attach listeners synchronously in `onPointerDown`; a declarative `{ enabled: isDragging }` hook attaches only on the next commit and drops every pointer event in between | New primitive `startPointerSession`, and the drag hooks no longer use `useEventListener` |
| R-7 | 22 of 27 "Escape" files are inline `onKeyDown` props on focused inputs, not global listeners | §6.5 rewritten: migration set is 8 files; 22 files explicitly left alone |
| R-8 | A bare window-level Escape handler has no layer coordination; nested `SettingsModal` + `SettingFontPicker` would both dismiss | Replacement is `useKeybindingScope(..., { isolate: true })` (existing `keybindingService.pushScope` at `:206`) and Base UI components |
| R-9 | `useClickOutside` with `composedPath()` breaks when a portaled Base UI `Select`/`DropdownMenu` renders outside the modal's DOM subtree | Moot: the hook was cancelled (R-7). Recorded because any future custom modal must not reintroduce it |
| R-11 | `no-unregistered-listeners` false-positives on WebGL canvas, worker, and plugin-iframe `message` targets | Allowlist expanded; limitations documented |
| R-12 | Deep-import inversion would forbid the deliberate dynamic `import()` in `Overlays.tsx`/`registrations.ts`/`deferred.ts`, re-introducing the ADR-081 entry-chunk leak | Rule must exempt `ImportExpression` |
| R-13 | `editorCommands.tsx` ledger figure (724) was already stale — 852 | Ledger pinned at implementation time |

### 11.2 Rejected — with evidence

| Id | Claim | Why it is rejected |
|---|---|---|
| R-4 | "`useDisposables` + `DisposableStore` is a StrictMode hazard: the store is disposed and the instance retains a drained reference" | The hazard does not exist in this implementation. `DisposableStore` has **no `_disposed` flag** (`grep _disposed` → no matches in `packages/utils/src/disposable.ts`); `dispose()` is only `clear()`, which empties `_items` and leaves the store reusable. mount → dispose → mount therefore works. The plan nonetheless drops the store from `useEventListener` because `useEffect` teardown is sufficient |
| R-10 | "Do not bump `@types/react`; Base UI/Radix peers are aligned with 19.1.x" | `@base-ui/react` declares `"@types/react": "^17 \|\| ^18 \|\| ^19"` (its `package.json` peerDependencies), so 19.2 satisfies the peer range. The proposed fallback is worse: `@base-ui/utils` is **not** a direct dependency of any workspace package, so it would introduce an MUI-internals dependency into `@workspace/utils` |
| R-14 | "Write a `DismissableLayer` + `LayerStack` component in `packages/ui`" | This already exists upstream and is mandated by `basalt/no-base-ui-imports-in-apps`: Base UI's `Dialog`/`Popover`/`Menu` are the layer stack (`useDismiss.js:89-116` walks `FloatingTree` children so only the topmost layer handles Escape). Writing `LayerStack` would be the shadow implementation the repo's anti-shadow rule forbids |
| R-15 | "Phase D is the wrong phase; enforcement is worthless until structure changes" | Partly right (R-1's ordering bug), mostly wrong as a conclusion: 4 of the 6 rules are independent of structure and are green now; the plan's own Phase A would also be unverifiable without them. The correct fix is to pull D5a forward, not to reorder the arc. Accepted in substance for R-1 only |
| R-16 | "`useEscapeKey`/`useClickOutside` must live in `packages/ui`, not `packages/utils`" | Consistent with §6.2 after R-7 — but both hooks were cancelled outright, so the placement question is moot. `useEventListener` and `startPointerSession` are DOM-generic and stay in `packages/utils`, which already ships DOM-typed, React-dependent code (`useDisposables`, `disposable.ts:176`) |

### 11.3 Items raised that are out of scope but recorded

- **Explicit code-split import policy** (how lazy chunks import subcomponents without
  barrel bloat) — belongs to Phase C, but interacts with R-12. It is the missing
  written contract behind ADR-081.
- **View-registry prop contract**: `viewRegistry` mounts views with
  `ViewProps { tab, paneId }` only, which is *why* dock views reach into global
  stores (`useVaultUiStore`). This is a Phase A root cause the original plan had
  not named. Add to Phase A scope.
- **`persistVersion` → real selector subscription** (`useTabsStore.subscribe(s => s.root, …)`)
  — Phase B, already implied, now with an explicit API.
- **Portal-safe dismissal for custom modals** (R-9) — keep as a documented
  constraint in `CONVENTIONS.md` when the dismissal rules land.

---

## 12. Review outcome — round 1 (commit `028af9df`)

Two independent reviewers audited the Phase D commit on separate axes
(standards, spec). This section records the disposition of every finding, so a
later reader does not re-argue settled decisions. **Applied** items are in the
follow-up commit; **rejected** items carry the reason they stay rejected.

### 12.1 Applied

| Id | Finding | Change |
| --- | --- | --- |
| S1 | `useKeybindingScope` had zero consumers | `CommandPalette` now uses the hook for its isolated Escape scope (it previously hand-called `pushScope`/`popScope`). §2.7 was also split into "app-level shortcut" vs "leaf-local keymap" — the calendar and canvas cases are the latter and legitimately use `useEventListener` |
| S2 | `vaultUiStore` in `lib/` violated §1.8 (`store/` for Zustand) | `features/vault/store.ts` → `store/index.ts`, `lib/vaultUiStore.ts` → `store/vaultUi.ts`. Import specifiers were unaffected (`./store` resolves to the directory index) |
| S3 | `contributions.ts` claimed layout-effect timing | Comment corrected: registration runs in `useEffect` (after paint) on purpose |
| B1 | Click swallower removed synchronously before the synthetic click | **Real regression, introduced by the previous commit.** The three cleanup removals are reverted; `{ once: true }` is the correct self-teardown |
| B2 | Listener rule was a whole-file count heuristic | Compares per `(target, event)` and exempts `{ once: true }` additions, which cannot accumulate. The false positive is what caused B1 |
| B2c | Budget script line counting and ledger parsing were brittle | Strips line comments, tolerates quote style, and counts lines the way `node.loc.end.line` does |
| B2b | Rule comment implied only `*.contribution` may be bare-imported | Comment corrected: nested `…/index` is also exempt because that barrel is itself subject to the rule |
| P2 | Listener migration incomplete | Calendar and canvas stay as `useEventListener` **by design** (see §12.2 P2); `popover/manager.ts` and the drag hooks are allowlisted with reasons; the two `packages/ui` sites remain open follow-ups |
| P4 | File-naming table missing | Added to CONVENTIONS §1.8, with the "file named after the thing it exports" rule |
| P5 | `no-deep-feature-imports` described as derived but left hardcoded | Implemented for real: any `features/<f>/<dir>/` is internal except `<f>/types.ts`. Verified it now catches `features/drawing/transclusion/loader`, which the old regex let through |

### 12.2 Rejected, with reason

| Id | Finding | Why it stays rejected |
| --- | --- | --- |
| P1 | `startPointerSession` + drag migration missing | Declared cut before implementation on risk grounds (pointer capture, drag thresholds, auto-scroll). Re-adding it later must be justified by a real defect, not by a plan checklist |
| P3 | `no-getstate-in-getter` should also flag arrow properties | Both surviving sites (`WorkspaceLayout:154,333`) are `getActivePath: () => store.getState()…` — **callbacks invoked later**, which is the correct pattern: they must read the current note at call time. Flagging them would "fix" code into a stale-closure bug. The rule targets literal `get` accessors precisely because those are read during render |
| P2 | Calendar should use a keybinding scope | A scope cannot express "ignore events while typing in the search box" without a context key, and capture-phase canvas interception must sit ahead of `KeybindingListener`. Migrating would trade a working guard for a regression |
| P6 | `WorkspaceLayout` edits are scope creep | Rule R2's own target was those lines (§6.1 exception added) |
| P7 | Boot runner belongs to Phase C | R-1: a barrel split without a runner registers nothing anywhere (§7 amended) |
| P8 / B2b | Bare `…/index` imports should be forbidden | Nested barrels are pure by construction — the rule applies to every `index.ts` |
| B3 | `shared/index.ts` re-exports are a Middle Man | That is the sanctioned cross-feature surface (§2.3); removing it would push callers into deep feature imports |

### 12.3 Lesson recorded

The listener rule's first version produced eight false positives on correctly
paired code, and I "fixed" the code to satisfy the rule instead of questioning the
rule. That turned a lint heuristic into a behavioural regression (B1). Rule for
future phases: **when a new rule fires on code that looks correct, the default
assumption is that the rule is wrong until proven otherwise.**
