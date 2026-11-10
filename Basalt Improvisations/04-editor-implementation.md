# Editor implementation: Obsidian vs Basalt

**Status:** implementation-level comparison, pass 1. `03-editor-core.md` is the
inventory (what exists); this document is how each mechanism is built and which
build is better.
**Pinned:** Obsidian 1.14.4 (`entry.js`, `app-1.14.4.css`) against Basalt
`packages/editor/src` at this commit.
**Evidence classes:** `[S]` static anchor, `[R]` recovered-code inference,
`[I]` synthesis, `[U]` unknown.

## 1. Verdict up front

1. **Obsidian's decoration pipeline is a compatibility shim, not a design.**
   Their editor wanted native CodeMirror 6 rendering but could not abandon the
   CodeMirror 5 `hypermd` parser their ecosystem and CSS are built on, so they
   wrap it: `defineMode("hypermd")` (`entry.js:133498`) → `StreamLanguage.define`
   (`entry.js:157764-157779`) → `Ep(cls, isLine)` fabricates a Lezer `NodeType`
   per **token class string** with `tokenClassNodeProp` / `lineClassNodeProp`
   (`entry.js:24899-24923`) → decorations are then matched by **string prefix**
   inside one ~230-line `buildDeco` (`entry.js:184636-184856`). The tree they
   decorate is flat: token leaves + line-class flags, no children.
2. **Basalt's pipeline is the native one.** Native Lezer markdown grammar
   (`editor-groups.ts:125` → `syntax/registry.ts`), a state field holding one
   inspectable `PreviewBuild` (`preview-state.ts:1-24`), a staged walk →
   collect → dispatch pipeline (`preview/index.ts`, `walk.ts`, `range-collector.ts`,
   `dispatch.ts`), and routing by **node type name** instead of string prefix.
   Every axis of the pipeline is stronger: typed structure, extensible dispatch,
   line-based overscan, no selection-repair feedback loop.
3. **Obsidian is ahead only in accumulated interaction edge cases**, not
   architecture: the `mousedown` gate, a 10 ms focus effect, a selection-repair
   transaction for concealed ranges, one `formatting-header` reveal special case,
   and a hardened save path with conflict merge. Basalt already reimplements
   three of them deliberately (`pointer-hold.ts`, focus effect, fold capture).
4. **Do not port their plumbing.** Port at most: `formatting-header` reveal
   semantics (§6.1) and the external-change conflict merge semantics (§5.8).

## 2. Stage-by-stage

| Stage                   | Obsidian 1.14.4                                                                                                                                      | Basalt                                                                                                                                                                                                                       | Better                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Syntax source           | CM5 `hypermd` stream parser bridged via `StreamLanguage`; node types fabricated from class strings (`entry.js:24899-24923`)                          | native `@codemirror/lang-markdown` + own grammar (`editor-groups.ts:125`)                                                                                                                                                    | **Basalt** — typed tree, real children, native incremental parse     |
| Decoration unit         | one `buildDeco` function, token class string tests (`entry.js:184636-184856`)                                                                        | `dispatch.ts` maps node names → handlers; collectors accumulate                                                                                                                                                              | **Basalt** — extensible, testable per construct                      |
| Build state             | `H3.tree` + `H3.decorations` fields mutated in place (`entry.js:184561-184573`)                                                                      | `PreviewBuild` immutable value in a `StateField` (`preview-state.ts:1-24`)                                                                                                                                                   | **Basalt** — inspectable, mappable, instrumentable                   |
| Parse budget            | `ensureSyntaxTree(state, viewport.to + 2000, 20)` — 2000 **chars** ahead, 20 ms (`entry.js:185567-185570`)                                           | `ensureSyntaxTree(state, parseTo, 16)` + 30 **lines** overscan (`constants.ts:11`, `live-preview.ts:58-90`)                                                                                                                  | **Basalt** — cheaper budget, line-accurate edge handling             |
| Incomplete tree         | decorations mapped through changes, no rebuild (`entry.js:184566-184570`)                                                                            | partial tree + `complete:false` + `frontier` clamps ranges, rebuild when tree grows (`walk.ts:108-128`, `range-collector.ts:36-42`)                                                                                          | **Basalt** — rerun is scheduled, not deferred to a later transaction |
| Gesture gate            | `mousedown` boolean in a ViewPlugin (`entry.js:183235-183239`)                                                                                       | `pointerHoldField` StateField (`pointer-hold.ts:1-20`)                                                                                                                                                                       | equivalent; Basalt's is state, so it survives transactions           |
| Selection reveal        | per-selection overlap + two special cases (`entry.js:184631-184664`)                                                                                 | per-selection for inline marks, per-active-line for block marks (`mark-hiding.ts:91-130`)                                                                                                                                    | **divergent** — see §5.3, this is the one to study                   |
| Selection repair        | dispatches a corrected selection via `setTimeout(0)` after remapping anchors across concealed ranges, up to 10 iterations (`entry.js:184582-184625`) | atomic ranges only (CM6 skips replaced spans natively) (`range-collector.ts:48-62`, `live-preview.ts:196-205`)                                                                                                               | **Basalt** — no async transaction feedback loop                      |
| Widget contract         | `eq` / `updateDOM` / `destroy` / `ignoreEvent` (`entry.js:183289-183348`)                                                                            | `eq` (10 widgets), `ignoreEvent` (10), `updateDOM` (`math-widget.ts:235,364`, `task-list.ts:166,392`, `embed-media.ts:141`), `destroy` (`dql-widget.ts:86`, `mermaid-widget.ts:209`)                                         | parity                                                               |
| Child ownership         | `MarkdownRenderChild` + `cleanupParentComponents` sweep over `_children` (`entry.js:126514-126526`)                                                  | registry + per-build `widgetModels` + `cache.ts`; teardown in widget `destroy()`                                                                                                                                             | **Basalt** — ownership is local, not a container sweep               |
| Decoration object reuse | none; rebuilt into a fresh `RangeSetBuilder` (`entry.js:184636`)                                                                                     | `lineDecoCache` / `markDecoCache` keyed by class name, never invalidated (`range-collector.ts:7-22`)                                                                                                                         | **Basalt**                                                           |
| Perf instrumentation    | none surfaced beyond `requestMeasure` usage                                                                                                          | counters for builds / widgets / toDom / nodes / bytes / sanitize hits (`rebuild-stats.ts:5-22`), dev walk log (`walk-benchmark.ts`), layout percentiles (`layout-probe.ts`), >100 ms long-task watchdog (`watchdog.ts:1-40`) | **Basalt** by a wide margin                                          |

## 3. What the CM5 bridge actually costs Obsidian

Concrete capabilities the bridge cannot provide `[R]`:

- **No children.** A node is a token class + a line flag. Nested constructs are
  reconstructed from string patterns and line prefixes (`line-HyperMD-list-line`,
  `entry.js:134109-134171`), which is why their `buildDeco` keeps `f`/`v` flags
  for image/embed state across tokens (`entry.js:184670-184676`).
- **No typed node identity.** Every consumer tests strings (`codeblock`,
  `formatting-header`, `hmd-link`, `hmd-embed`, `hmd-math`) instead of asking a
  typed tree.
- **Incremental granularity is line-based**, the CM5 model, not range-based.
- **`ensureSyntaxTree` can only be as good as the stream parser** feeding it.

What the bridge _buys_ them: a decade-stable string vocabulary that their whole
CSS surface and every community theme targets. That is an ecosystem asset, not
architecture — and it is exactly the flat namespace we already decided not to
copy (`02-token-crosswalk.md` §8).

## 4. Where the pipelines differ in _kind_, not degree

**Obsidian mutates, Basalt re-derives.** `H3` keeps `this.tree` and
`this.decorations` and mutates them in `update()` (`entry.js:184561-184573`); the
`z3` subclass additionally repairs the document selection as a side effect
(`entry.js:184582-184625`). Basalt never mutates a build: `livePreviewField`
returns a new `PreviewBuild`, and composition/pointer-hold **map** the previous
build through the change set instead of rebuilding (`live-preview.ts:152-178`).

Consequence worth internalizing: Obsidian's side effects mean decoration state
and selection state are coupled; ours are not. When a bug in ours looks like
"selection jumps while typing", it is not this class of bug.

## 5. Mechanism notes

### 5.1 Scheduling

Obsidian rebuilds when the tree identity, viewport, or selection changes, or
when transactions carry their internal trigger effects; otherwise it maps
(`entry.js:184570-184573`). A second decorations field re-checks
`ensureSyntaxTree` with a 20 ms budget and suppresses rebuild while composing or
holding the mouse (`entry.js:185567-185574`). Focus transitions are re-dispatched
after 10 ms (`entry.js:185636-185670`), and mouseup re-dispatches 50 ms later
(`entry.js:185638-185715`).

Basalt's gate is a single state field: doc change, selection set, effects, window
change, tree growth, pointer-hold change, or an explicit `rebuildPreview`
(`live-preview.ts:148-195`). The window is fed by a separate view plugin that
dispatches only when the computed window actually differs
(`live-preview.ts:245-285`).

**Read:** ours is one loop with seven named inputs; theirs is one loop plus two
timers plus a feedback transaction. Ours is easier to reason about; theirs is
the product of fixing specific gesture bugs in place. Keep ours.

### 5.2 Reveal rules — the one place to learn from them

Obsidian reveals a hidden span when the selection overlaps it (`entry.js:184631-184633`),
then adds two exceptions:

- `formatting-header` is revealed when **the line's trimmed text equals the token
  text** — i.e. a heading marker alone on a line is always shown raw
  (`entry.js:184652-184654`).
- `formatting-quote` is decided at **line** granularity and replaced with either
  a transparent mark or a blockquote-border span widget (`entry.js:184654-184658`;
  widgets `d3`/`m3` at `entry.js:183267-183288`).

Basalt reveals block marks (`HeaderMark`, `QuoteMark`) whenever the node sits on
the **active line** (`mark-hiding.ts:91-105`) and inline marks when the selection
touches the span (`mark-hiding.ts:108-130`); reading mode forces `activeLine`
null so everything renders rich (`context.ts:18-28`).

**Difference that reaches the screen:** on a line containing only `###`,
Obsidian shows `###` regardless of cursor; Basalt hides it unless the line is
active. On an inactive heading line Obsidian hides the marker and keeps the
heading class; Basalt does the same. This is a small, checkable UX delta and the
kind of thing that makes an editor "feel" different — worth a screenshot pair
before deciding.

### 5.3 Atomic ranges

Ours: `addReplace(..., atomic)` → `finishAtomic()` builds an `atomicRanges`
decoration set (`range-collector.ts:48-62`) supplied through
`EditorView.atomicRanges` (`live-preview.ts:196-205`). Behavior when the caret
enters a block: no replace is emitted, so raw source becomes editable
(`preview-state.ts:9-12`).

Theirs: replacements are `Decoration.replace({})` (`entry.js:183223-183225`),
plus the explicit selection remap described in §2. **Read:** CM6's atomic ranges
already skip replaced spans; their remap exists because their marks are emitted
conditionally per selection, so a cursor can end up inside a span that just
stopped being decorated. Ours does not have that failure mode.

### 5.4 Widget reuse

All ten Basalt block widgets implement `eq`, ten implement `ignoreEvent`, and
the interactive ones implement `updateDOM`/`destroy`. With `eq` returning true
CodeMirror keeps the existing DOM across rebuilds, so per-build `widgetModels`
(`walk.ts:160-162`) does **not** imply DOM churn. Obsidian's widgets implement
the same subset (`entry.js:183289-183348`) but rely on a container sweep for
teardown (`entry.js:126514-126526`).

### 5.5 Modes

Obsidian runs **two live views** per note (`editMode` = internal `t5`,
`previewMode` = `MarkdownPreviewView`, `entry.js:187377-187388`) and switches by
`hide()`/`show()`, saving and restoring: fold info through `app.foldManager`
(`entry.js:187699-187755`), scroll through `setEphemeralState`
(`entry.js:187859-187864`), and per-file state `{mode, source, backlinks}`
(`entry.js:187531-187540`).

Basalt swaps extensions in one view through a `Compartment`
(`editor.ts` `readingModeExtras`, `render-mode.ts`) and captures/restores state
explicitly: `captureFoldInfo` / `foldEffectsFor` with line-count validation
before re-applying folds (`editorViewStateAdapter.ts:4-107`).

**Read:** same guarantees, one view instead of two, and our fold restore is
defensive (`folds.lines === numLines` guard, `editorViewStateAdapter.ts:94-101`) —
Obsidian's `applyFoldInfo` has no visible equivalent guard `[U]`. Cheaper and safer.

### 5.6 Save path and external change

Obsidian's `TextFileView` is a hardened writer: `lastSavedData`/`saving`/`saveAgain`
reentrancy guards, 2000 ms debounced save, self-write suppression
(`if (!this.saving)` in `onModify`), write-failure rollback that restores
`lastSavedData` and keeps a backup, and — the interesting part — an external-change
merge (`entry.js:153703-153790`): if the file changed underneath a dirty buffer,
it merges `lastSaved → currentViewData → newText` and surfaces a "file changed"
notice.

Our equivalent is the Rust write choke-point (`docs/conventions/rust.md` §11.6),
which is stronger on ordering but is not visible in this comparison; whether the
renderer merges an external change into a dirty buffer is `[U]` here and belongs
in a save-path document.

### 5.7 Instrumentation (our lever)

`rebuild-stats.ts` counts builds, widgets, `toDom` calls, nodes visited, doc bytes
visited, and sanitize cache hits/misses; `walk-benchmark.ts` logs per-build
elapsed time in dev; `layout-probe.ts` collects frame-spanning layout percentiles;
`watchdog.ts` flags >100 ms long tasks. Obsidian exposes nothing comparable `[S]`.

This is why every parity claim in these documents can be _measured_ on our side
and only _reasoned about_ on theirs.

## 6. Deltas worth closing — implementation level

| #   | Change                                                                                                                           | Cost                          | Why it is worth it                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| 6.1 | `formatting-header` reveal rule: show a marker-only heading line raw regardless of focus (`entry.js:184652-184654`)              | ~10 lines in `mark-hiding.ts` | observable typing difference; cheap to verify with one screenshot pair |
| 6.2 | Line-granular quote reveal: decide `QuoteMark` visibility by line, not per selection (`entry.js:184654-184658`)                  | small, `mark-hiding.ts`       | nearby visual jitter while arrowing through blockquotes                |
| 6.3 | External-change merge semantics for a dirty buffer (§5.6)                                                                        | medium                        | silent data-loss class; needs a decision, not a port                   |
| 6.4 | Nothing else. Do not adopt: token-class bridge, selection-remap transaction, two-live-views mode model, container-sweep teardown | —                             | each is a workaround for a constraint we do not have                   |

## 7. Unknowns

- **Rendered verdict needs CDP.** Every "reaches the screen" claim above is `[I]`
  from code. Computed-style comparison (`font-size`, `line-height`, `padding`,
  `margin`) requires Obsidian under `--remote-debugging-port` and Basalt on 9222
  with the same note.
- **`editorLivePreviewField` semantics `[U]`.** It exists (`entry.js:157652-157653`)
  but no anchor in the traced slice sets it to true.
- **Obsidian's reading-surface virtualization `[U]`.** `MarkdownPreviewRenderer`
  owns sections and post-processors (`entry.js:126527-126535`), but the
  virtualization queue itself was not traced.
- **Perf parity `[U]`.** Cannot be established from a bundle; needs the 25k-note
  fixture and our own `rebuild-stats` numbers as the baseline.
