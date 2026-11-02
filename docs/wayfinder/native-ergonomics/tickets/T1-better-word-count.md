# T1: Selection Word and Character Count in StatusBar

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Show live selected-text word and char counts in StatusBar, falling back to document totals when nothing is selected.

## Context

Source: better-word-count by lukeleppan (620,858 downloads). Inspected src/editor/EditorPlugin.ts (ViewPlugin update on Transaction.userEvent select, iterRange over selection) and src/status/StatusBar.ts (debounced 20ms update, getWordCount and getCharacterCount from src/utils/StatUtils, prefix plus metric rows).

Basalt already shows document totals in apps/desktop/src/renderer/app-shell/StatusBar.tsx via useActiveNoteStore docStats. Missing: selection-aware override.

## Deliverable

- Extend editor selection state to expose selected text or selection ranges plus a selectionStats field (words, characters).
- StatusBar shows selection counts when selection is non-empty, else document totals.
- Word counting rule: match StatUtils getWordCount semantics (whitespace split on visible text, ignore empty).
- Characterization test: empty selection shows doc totals; non-empty selection shows selection counts.

## Resolution

Implemented `computeSelectionStats` in `apps/desktop/src/renderer/features/editor/lib/selectionStats.ts` matching `better-word-count` whitespace-split semantics. Wired into `useActiveNoteStore` as `selectionStats: SelectionStats | null` with 20ms debounced updates in `EditorController.ts` on selection changes. `StatusBar.tsx` dynamically renders selection counts (`selectionStats ?? docStats`) with full characterization tests passing.
