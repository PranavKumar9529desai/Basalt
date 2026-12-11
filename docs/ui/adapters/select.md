# Select adapter

`packages/ui/src/components/ui/select.tsx` wraps the vendor `Select` and its
parts from `@ui-sdk/react/select`. It bakes the `--sat-*` tokens into every
part and exposes flat compound parts, not a namespace object.

## Surface

```ts
import {
  Select,
  SelectClear,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  createSelectController,
  type SelectItemData,
  type SelectProps,
} from "@workspace/ui/components/ui/select";
```

- `SelectProps`: `value/defaultValue?: string | null`, `onValueChange(value, details)`,
  `items?: SelectItemData[]`, `open/defaultOpen`, `onOpenChange`,
  `onHighlight`, `controller`, `placeholder`, `disabled`, `readOnly`.
- `SelectItemData` is `{ value, label, keywords?, disabled? }`; `keywords` and
  `disabled` are forwarded to the vendor list data instead of being dropped.
- `onValueChange` forwards the vendor's `string | null` verbatim. `null` is
  user-reachable through `SelectClear`, so callers guard it rather than the
  adapter swallowing it (spec §6.7). No `as string` cast may paper over it.
- `details` is the shared `ChangeDetails` with reasons
  `item-press|clear-press|reset|restore|imperative`; `details.cancel()` stops a
  change.

## Trigger

`SelectTrigger` renders a chevron-down icon by default (`chevron`, default
`true`); pass `chevron={false}` only when a caller supplies its own icon.
`size` is `"default"` (h-[30px], body type) or `"sm"` (h-7, compact type).
Callers no longer hand-render chevrons.

## Parts

- `SelectGroup` / `SelectGroupLabel` name a group of items; the group hides
  while none of its items shows.
- `SelectLabel` names the trigger; `SelectSeparator` is a visual break.
- `SelectClear` returns a single value to `null` and refocuses the trigger. It
  requires `aria-label` and defaults its child to the shared clear glyph. Keep
  it beside the trigger, never inside it (a button cannot contain a button).

Not wrapped in v1: scroll arrows, `SelectEmpty`, `SelectStatus`, `SelectAll`,
`SelectValueIcon`, `SelectItemIcon`, `SelectInput`, `SelectList`.

## Slots

The vendor renders `data-slot="select-*"` names (`select-trigger`,
`select-content`, `select-item`, `select-group`, `select-group-label`,
`select-label`, `select-separator`, `select-clear`); the adapter passes no
false slot names of its own (Strategy A, spec §6.8).

## Consumers

- `features/settings/components/controls/SettingDropdown.tsx` (guards null)
- `features/tasks/components/create-task-modal/Fields.tsx` (`LabeledSelect`)
- `features/export/components/ExportDialog.tsx` (page size, orientation)
- `features/bases/components/BulkEditBar.tsx` (property, operation, value)
- `features/bases/components/PropertySelectEditor.tsx`
