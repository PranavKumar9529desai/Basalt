# Toggle adapter

`packages/ui/src/components/ui/toggle.tsx` wraps the vendor `Toggle`,
`ToggleGroup` and `ToggleIcon` parts from `@ui-sdk/react/toggle`
(ADR-0136). It replaces interim `aria-pressed` Buttons; the vendor owns press
semantics and the roving tab stop, the adapter owns the Basalt classes.

## Surface

```ts
import {
  Toggle,
  ToggleGroup,
  ToggleIcon,
  createToggleController,
  createToggleGroupController,
  type ToggleProps,
  type ToggleGroupProps,
} from "@workspace/ui/components/ui/toggle";
```

- `ToggleProps`: button attributes minus `value/defaultValue/onChange/onSelect`,
  plus `pressed/defaultPressed/onPressedChange(pressed, details)`, `value?`,
  `focusableWhenDisabled?`, `controller?`, `render?` and
  `size?: default|sm|lg|xs|icon|icon-sm|icon-xs` (geometry copied from
  `button.tsx`).
- `ToggleGroupProps<T>`: `value/defaultValue?: T[]`,
  `onValueChange(value, details)`, `multiple`, `deselectable`, `disabled`,
  `orientation`, `loop`, `controller`, `render`, and a **required** `name`
  rendered as the group's `aria-label`.
- `details` is the shared `ChangeDetails` from `popup-placement.ts` with the
  vendor reason vocabulary (`press|imperative`, `item-press|imperative`);
  `details.cancel()` stops a press.
- `render` forwards to the vendor part, so `TooltipTrigger render={<Toggle/>}`
  works unchanged.

## Behavior

- A press flips `aria-pressed` and `data-pressed`; the accessible name never
  changes with state. `aria-disabled`/`data-disabled` follow `disabled`.
- `focusableWhenDisabled` keeps a standalone toggle in the tab order
  (`aria-disabled`, no native `disabled`); inside a group items stay reachable
  and arrow keys skip-past them without pressing.
- A group is one tab stop. Arrow keys move focus only (Space/Enter presses),
  unlike SegmentedControl/Radio.
- Group values are always `T[]` in document order, even without `multiple`.

## Slots

The vendor renders `data-slot="toggle"`, `toggle-group` and `toggle-icon`;
the adapter passes no `data-slot` of its own (Strategy A, spec §6.8).

## Consumers

- `app-shell/DockControl.tsx` — icon-only, stable "Toggle <side> dock" name,
  `pressed={!collapsed}`, inverted handler.
- `features/assets/components/AssetsBrowser.tsx` — orphan/duplicate filters,
  tinted via `className`.
- `features/calendar/components/EventCalendarHeader.tsx` — hide completed.
- `features/bases/components/ViewConfigPopover.tsx` — per-field toggles.
- `features/bases/components/BasesToolbar.tsx` — search-open toggle.
- `features/tags/components/TagHygieneFooter.tsx` — singleton-only filter.
- `command-palette/CommandItemRow.tsx` — pin, stable `Pin <command>` name.
- `features/search/components/SearchOptionToggles.tsx` — one
  `ToggleGroup multiple` named "Search options"; presses are diffed back into
  the existing `toggleSearchOption` calls.

## Documented non-migrants

These sites keep their interim controls (spec §6.1) and are not owned by this
ticket's change set:

- `app-shell/views/HtmlWidgetView.tsx:119` — the label swaps with state, the
  anti-pattern a toggle exists to remove.
- `features/bases/components/ListBody.tsx:314` — row selection, not a binary toggle.
- `features/settings/components/controls/SettingFontPicker.tsx:139` — virtualized option rows.
- `features/settings/components/controls/SettingColor.tsx:43` and
  `features/calendar/components/EventFormDialog.tsx:128` — swatch grids; a
  radio/segmented decision (spec §6.2), not a toggle. The EventFormDialog swatch
  grid carries the comment at the site.
