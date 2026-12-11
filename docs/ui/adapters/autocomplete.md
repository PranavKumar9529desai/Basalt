# Autocomplete adapter

`packages/ui/src/components/ui/autocomplete.tsx` wraps `@ui-sdk/react/autocomplete`
(ADR-0136). Flat compound parts; string values; suggestions are helpful, not a
restricted choice. Consumers import `@workspace/ui/components/ui/autocomplete`,
never vendor modules. It is distinct from Combobox: any text is valid, choosing a
suggestion fills text; it does not require selecting an option.

## Surface

Root `AutocompleteProps` mirrors vendor Autocomplete minus `presentation`:
`value?` / `defaultValue?`; `onValueChange?(value, details)` where `details`
includes cancellation, reason/source/event and `item?` for chosen suggestions;
`open?` / `defaultOpen?` / `onOpenChange?`; `onSubmit?(value, details)`;
`items?`; `emptyItems?`; `filter?: "contains" | "startsWith" | "fuzzy" | false
| custom` (actual type is vendor `SearchFilter<string>`); `inlineComplete?`;
`autoHighlight?`; `openOnFocus?`; `submitOnSelect?`; `loop?`; `modal?`;
`status?`; `onHighlight?`; `onLoadMore?`; `controller?`; `disabled?`;
`readOnly?`. `AutocompleteItemData` is the vendor string-list data entry:
bare string, `{ value, label?, keywords?, disabled? }`, group, or separator as
accepted by `ListData<string>`. Root `items` converts plain arrays for vendor;
groups/separators pass through. `value` chosen for a suggestion uses its `value`;
the field receives its `label` (or value when no label); filtering matches label
and keywords.

Parts: `AutocompleteLabel`, `AutocompleteInput`, `AutocompleteTrigger`,
`AutocompleteClear`, `AutocompleteContent`, `AutocompleteList`,
`AutocompleteItem`, `AutocompleteItemText`, `AutocompleteItemIcon`,
`AutocompleteEmpty`, `AutocompleteStatus?` (vendor part not adapted; see
source), `AutocompleteGroup`, `AutocompleteGroupLabel`, `AutocompleteSeparator`.
Only exported parts are public. Trigger and Clear require `aria-label`; trigger
defaults to chevron-down, clear to close icon, size 14. Item props include
`value`, `label?`, `keywords?`, `disabled?`, `index?`; item icon is
decorative; item text marks matched text. Empty/list render state includes query,
items, status, open, presentation where vendor supplies it. Parts accept
`render?: PartRender<State>` in addition to normal attributes/children where
shipped; root accepts no `render`. Required `AutocompleteItemIcon` children are
caller-provided icons. (`AutocompleteStatus` in this doc note is vendor-only;
it is not exported by this adapter.)

## Placement

`AutocompleteContent` accepts `side`, `align` (default `start`),
`sideOffset`, `alignOffset`, `collisionPadding`, `anchor`, `keepMounted`,
plus normal content props. Placement uses `resolvePopupPlacement` from
`popup-placement.ts`, content uses shared `selectContentClassName`, and popup
renders in place in the top layer. No manual portal, FloatingCoords, scroll /
resize listeners, or hand-role machinery. Vendor autocomplete + combobox share
the lazy `ui-list` chunk; `chunks.test.ts` verifies assignment and no preload;
`popup-placement.test.ts` verifies shared placement.

## Keyboard, escape, consumer

Focus stays in input. Typing filters; arrows move highlight; Enter picks a
highlighted suggestion or, with no highlighted suggestion, calls `onSubmit` with
typed text. Enter-with-no-highlight commits typed text. Choosing a suggestion
calls `onValueChange`; `submitOnSelect` also calls `onSubmit`. Pick + commit
double-apply is accepted/benign for callers that debounce `onValueChange`.
Clear restores focus. Escape closes only suggestions; it does not close a host
popover. Nested-in-popover tests prove Escape unwinds autocomplete → popover on
a following Escape. Host popover receives Escape only after list is closed.

Consumer: `FilterValueInput` (bases filter value editor) preserves exported
props `property, operator, value, result, onChange, onCommit`. Its async suggestion
effect keeps a cancelled flag; suggestions are `{ value, label, icon? }[]`, root
`items` receives `{ value, label }[]`, `filter={false}`, `openOnFocus`,
`submitOnSelect`, `onSubmit`, controlled value/open. It renders icon + label
items; pick commits suggestion value, free-text Enter commits typed value, pick
calls `onChange` then `onSubmit`/commit. Empty message is `No matching values`.
Suggestions can render with icons. `FilterBuilderPopover.tsx` remains read-only;
its props are unchanged.

Behavioral coverage: `autocomplete.test.tsx`, `FilterValueInput.test.tsx`, nested
popover Escape, query retention, chips/selection coverage in Combobox tests, and
existing FilterBuilder / BasesToolbar regressions named by T20.
