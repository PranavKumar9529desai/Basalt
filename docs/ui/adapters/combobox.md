# Combobox adapter

`packages/ui/src/components/ui/combobox.tsx` wraps the vendor Combobox parts from
`@ui-sdk/react/combobox` (ADR-0136). Flat compound parts; values are strings.
Consumers import `@workspace/ui/components/ui/combobox`, never vendor modules.

## Surface

`ComboboxItemData` is `{ value: string; label: string }`. `items` renders nothing
by itself; callers render `ComboboxItem` rows (or a list render function in
vendor style), using `value` as identity and `label` as display text.

Root props shipped by the adapter:

- `value?: string | readonly string[] | null`; `defaultValue?`; `multiple?`.
  Single selection exposes `string | null`. With `multiple`, value is a list,
  `onValueChange` receives `string[]`, choice toggles membership, and the list
  stays open. Empty selection is `null` single / `[]` multiple; null is exposed
  for Clear / delete-all. Controlled callers own updates.
- `onValueChange?(value: string | string[] | null)`.
- `query?` / `defaultQuery?` / `onQueryChange?(query)`; query is separate from
  selected value. `keepQuery?` applies to `multiple`: retain query after choosing
  instead of clearing it. Default multiple choice clears query; single choice
  restores the selected label when closed.
- `itemToLabel?(value: string) => string`: label lookup for selected values whose
  item is not rendered (including chips), not a value converter.
- `items?`, `allowCustomValue?`, `autoHighlight?: boolean | "always" |
  "selected"`, `open?`, `defaultOpen?`, `onOpenChange?`, `onHighlight?`,
  `disabled?`, `readOnly?`, `children?`. Unknown props are not part of this
  adapter; check `combobox.tsx` before adding any.

Parts: `ComboboxInput`, `ComboboxTrigger`, `ComboboxContent`, `ComboboxList`,
`ComboboxItem`, `ComboboxItemText`, `ComboboxItemIndicator`, `ComboboxEmpty`,
`ComboboxCreate`, `ComboboxChips`, `ComboboxChip`, `ComboboxChipRemove`,
`ComboboxValue`. `ComboboxCreate` receives `onCreate(query)`; creation itself
does not select anything—add the created item and select it. `ComboboxValue`
render state supplies selected value(s) plus `labels`; chips compose
`ComboboxChip value`, `ComboboxChipRemove aria-label`, and chip content.
`ComboboxChipRemove` requires a caller-provided accessible name.

Chips consumer: `PropertyTagEditor` uses `multiple`, `allowCustomValue`,
`itemToLabel`, `ComboboxChips`, `ComboboxValue`, `ComboboxChip`,
`ComboboxChipRemove`, `ComboboxInput`, `ComboboxItem*`, chip removal, query
tracking, custom values, and existing list operations for add/remove. Single
consumer: `SuggestionInput` uses controlled value + query, `itemToLabel`,
`allowCustomValue`, highlight tracking, and commit-on-pick handling.

## Placement and scope

`ComboboxContent` accepts `side`, `align` (default `start`), `sideOffset`,
`alignOffset`, `collisionPadding`, `anchor`, `keepMounted`, plus normal
content props. Placement resolves through `resolvePopupPlacement` in
`popup-placement.ts`; do not add per-feature portals, coordinate math,
scroll/resize listeners, or hand-written combobox/listbox roles. Popups render in
place in the top layer. `side` uses logical `start` / `end`, not inline sides.

Vendor combobox + autocomplete modules share the lazy `ui-list` chunk in
`apps/desktop/vite/manualChunks.ts`; `apps/desktop/vite/chunks.test.ts` pins
assignment, preload exclusion, and size. `popup-placement.test.ts` pins shared
placement. Build/verify changes run those bounded tests.

## Keyboard and nested popover

Focus stays in the input. Arrows move highlight, Enter chooses / applies,
`allowCustomValue` permits unmatched text, chip remove removes a chip, and chip
navigation follows vendor behavior. Escape closes the open list first without
closing a host popover; a following Escape can unwind the host. Nested
`FilterBuilderPopover` content keeps host popover open while list Escape is
consumed. Combobox content uses shared popup dismissal, not a second Escape
handler.

Behavioral coverage: `combobox.test.tsx` (multiple + chips + removal, custom
value, item label, query behavior; `keepQuery` query retention is checked by
bounded runtime probe) plus live
consumers `PropertyCell.test.tsx`, `BulkEditBar.test.tsx`, `TableBody.test.tsx`,
`PropertyTagEditor`, `SuggestionInput`, and screenshot scenario
`scripts/agent/scenarios/bases-editor-shots.ts`. Keep shipped props; changes
removing `multiple`, chips, `ComboboxCreate`, `itemToLabel`, or `keepQuery`
must migrate both consumers in the same change.
