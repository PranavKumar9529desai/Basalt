# T3: Floating Editing Toolbar on Text Selection

- **Type**: task
- **Status**: open
- **Blocked by**: T2

## Question

Show a selection-anchored formatting popover with bold italic strikethrough code highlight link and headings.

## Context

Source: editing-toolbar by PKM-er (2,020,013 downloads, fork of cMenu by chetachiezikeuzor). Inspected src/plugin/main.ts (modCommands list: insert-embed insert-link insert-tag insert-wikilink toggle-bold toggle-italics, cMenuPopover positioned near selection, selfDestruct on selection collapse) and src/modals/cMenuModal.ts (popover with icon buttons dispatching editor commands).

Basalt already has editor formatting commands in shared/commands. Missing: floating selection-anchored UI.

## Deliverable

- ViewPlugin in packages/editor measuring coordsAtPos of selection head, showing Radix popover only for non-collapsed selections.
- Buttons dispatch existing CM6 formatting transactions: bold italic strikethrough inline-code highlight link heading.
- Styling uses --sat-* tokens and packages/ui primitives only.
- Characterization test: collapsed selection hides toolbar, non-empty selection shows it, button click wraps selection.

## Resolution

Unresolved.
