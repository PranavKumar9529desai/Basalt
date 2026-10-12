# T2: Outliner Keymaps and List Subtree Operations

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Implement Tab and Shift-Tab subtree indent and dedent plus Alt-Arrow item moves and task toggle as CM6 keymaps.

## Context

Source: obsidian-outliner by vslinko (1,447,875 downloads). Inspected src/features/TabBehaviourOverride.ts (Prec.highest keymap Tab with createKeymapRunCallback check plus run), src/features/ShiftTabBehaviourOverride.ts (same shape for outdent), src/features/ListsMovementCommands.ts (addCommand move-list-item-up with Mod-Shift-ArrowUp and move-list-item-down, plus IndentList OutdentList MoveListUp MoveListDown operations), src/operations/IndentList.ts (indent list node with children preservation).

Basalt editor lives in packages/editor with CM6 compartments. No list-tree operations exist yet.

## Deliverable

- New CM6 keymap extension in packages/editor for list context: Tab indent, Shift-Tab dedent, Mod-Shift-ArrowUp and ArrowDown move item with subtree, Mod-Enter toggle task checkbox.
- Guard: only run when cursor line is a list item, else return false so default Tab applies.
- Indent rule mirrors IndentList: increase indent of item plus descendants by one level, preserve markers.
- Characterization test: indent then dedent round-trips, move up then down round-trips, toggle flips checkbox.

## Resolution

Implemented in `packages/editor/src/input/outliner-keymap.ts` and `outliner-mutations.ts` with 4-space CommonMark-compliant indent unit, ListItem/TaskMarker tree guards (code-safe by construction), Tab shift-dedent convention, and Mod-Shift-ArrowUp/Down item movement. 14 characterization tests in `packages/editor/tests/input/outliner-keymap.test.ts` pass (indent round-trips, move round-trips, checkbox toggle, table/fence guards).
