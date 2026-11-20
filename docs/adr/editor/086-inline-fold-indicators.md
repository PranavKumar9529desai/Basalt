# ADR-086: Inline Fold Indicators and Fold-State Safety

**Decision (TL;DR):** Fold chrome is a viewport-scoped `ViewPlugin` of zero-width indicator widgets, shared by edit and reading mode; edits inside folded ranges unfold them; Fold all is document-wide.

## Status

Accepted (2026-10-24); amended 2026-11-19 (fold ownership facet; callout
header owns its fold)

**Extends:** ADR-012 (decoration pipeline), ADR-016 (editor sizer DOM), ADR-085 (window-scoped presentation).

## Context

`codeFolding()` supplies fold ranges and `foldKeymap` toggles them, but the editor had no visible fold affordance: no indicator widget, no fold gutter, and no hover target. Folding worked only through keybindings and commands. `Fold all` used a viewport-scoped helper (`visibleRanges` + selection), so its name promised document-wide behavior it did not deliver. Reading mode runs the same CodeMirror pipeline but had no fold UI because the chrome and keymap lived only in the edit extension group.

Two correctness problems come with visible folding:

1. A collapsed range hides text. Cursor movement and programmatic edits must not enter it.
2. A document edit that intersects a folded range must not apply invisibly inside hidden text.

## Decision

### 1. One indicator per visible foldable line

A `ViewPlugin` builds a `DecorationSet` from `view.viewportLineBlocks` only:

- For each line block, find the first folded range overlapping the line, otherwise `foldable(state, line.from, line.to)`.
- Place a zero-width widget at the first non-whitespace offset.
- Two shared `WidgetType` instances (`folded`, `unfolded`) implement `eq`, so CodeMirror reuses DOM between rebuilds.
- Clicking checks the current state: a folded range dispatches `unfoldEffect`; otherwise `foldable()` dispatches `foldEffect`.
- A folded line keeps its indicator visible; an unfolded line reveals it on line hover.

The widget consumes no text width: the glyph is absolutely positioned into the line's left margin, so enabling folds never shifts content.

### 2. Atomic ranges and unfold-on-edit

- `EditorView.atomicRanges` maps to `foldedRanges(state)`, keeping cursor movement out of hidden ranges.
- An `EditorState.transactionFilter` maps the previous fold set through each document change, finds changed ranges that intersect a mapped fold, and appends `unfoldEffect`s with `sequential: true`. The transaction and the unfold apply together; no edit lands inside hidden text.

### 3. Shared by both editor modes

The indicator, atomic ranges, transaction filter, and `foldKeymap` live in the shared base extensions, not the edit-only group. Edit and reading mode therefore use one fold state and one set of effects; only the surrounding line presentation differs.

### 4. Document-wide commands

`Fold all` / `Unfold all` call the document-wide `foldAll` / `unfoldAll` from `@codemirror/language` and are permitted in reading mode. The previous viewport-only helpers are deleted rather than kept under a misleading name.

### 5. Gutter and indicator chrome

Line-number gutters render in the interface font at `0.75em` with tabular digits. The fold indicator's wrapper has zero width; its glyph is offset into the left margin. The line reset removes CodeMirror's default 6px line padding, so the indicator carries 11px end padding (5px glyph inset + 6px padding) to keep the same visual gap without shifting text.

## Performance

- Indicator cost is proportional to foldable **visible** lines, not document size. It rebuilds on document change, viewport change, language change, or fold-state change; composition maps decorations instead.
- `Fold all` is O(document foldable lines) and is explicitly user-invoked. On very large notes it can occupy a frame; it is not on the typing path.

## Invariants (enforced)

| Test | Asserts |
|---|---|
| `packages/editor/tests/integration/fold-indicator.test.ts` | Indicator renders on a foldable heading; click folds and unfolds; folded indicator stays visible; an edit inside a folded range unfolds it; document-wide fold-all then unfold-all clears all folds. |
| `packages/editor/tests/integration/gutter-reparent.test.ts` | The patched `@codemirror/view` keeps gutters inside the content wrapper across `setState`, including `side: "after"`. |

## Consequences

- Editing and reading share one fold model; no second renderer or fold state.
- **Fold ownership is a facet, not a special case.** `foldOwnedFacet` lets a
  construct claim a line's fold affordance, and `collectFoldTargets` /
  `foldAllTargets` skip owned lines. A callout header is owned
  (`preview/callouts.ts`): the authored `[!type]±` marker is the only fold it
  offers, rendered as a chevron after the title, so the generic inline chevron
  and Fold all add nothing there. Body lines keep their stock folds — the body
  is editable markdown.
- The fold indicator is mouse-driven; keyboard folding is available through the shared fold keymap and the Fold/Unfold all commands.
- Indicator rebuild performs `foldable()` per visible line on every document change. This is bounded by the viewport, but it is measurable on a very large viewport; a future optimization can skip unchanged lines.
- Fold-all remains a blocking document walk; if it becomes a problem on multi-megabyte notes, it needs scheduling rather than a viewport-scoped replacement.

## References

- `packages/editor/src/preview/fold-indicator.ts` — indicator widget, decorations, atomic ranges, unfold-on-edit filter.
- `packages/editor/src/editor-groups.ts` — shared extension placement and fold keymap.
- `packages/editor/src/styling/base.ts` — indicator and gutter styling.
- `apps/desktop/src/renderer/shared/commands/editorCommands.tsx` — document-wide Fold all / Unfold all.
- `packages/editor/tests/integration/fold-indicator.test.ts`, `gutter-reparent.test.ts` — invariants.
