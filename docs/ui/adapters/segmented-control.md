# SegmentedControl adapter

`packages/ui/src/components/ui/segmented-control.tsx` wraps the vendor
`SegmentedControl`, `SegmentedControlItem` and `SegmentedControlIndicator`
parts from `@ui-sdk/react/segmented-control`. It replaces single-select
`aria-pressed` button rows with one radio-semantics control (Radio itself is a
no-go, spec §6.2).

## Surface

```ts
import {
  SegmentedControl,
  SegmentedControlItem,
  SegmentedControlIndicator,
  createSegmentedControlController,
  type SegmentedControlProps,
} from "@workspace/ui/components/ui/segmented-control";
```

- `SegmentedControlProps<T>`: `value/defaultValue?: T | null`,
  `onValueChange(value, details)`, **required `name`** (form field name),
  `size?: "sm" | "default"` (default `"sm"`), `disabled`, `readOnly`,
  `required`, `form`, `loop`, `orientation`, `controller`, `render`.
- `onValueChange` receives `T`; the vendor's `null` (deselect/reset) is
  swallowed at the seam because there is no deselect gesture here. `value`
  still accepts `T | null`.
- `size` travels to the items through adapter-local context, like
  `dialog.tsx`; items take no `size` prop.
- `details` is the shared `ChangeDetails` with reasons
  `item-press|list-navigation|reset|restore|imperative`; `details.cancel()`
  stops a change.

## Behavior

- Semantics are a radio group: one tab stop (on the checked item), arrow keys
  move **and** check, disabled items are skipped, `loop={false}` stops at the
  ends, and a hidden native radio submits `name`.
- `aria-label`/name the control; items use their visible text or an explicit
  `aria-label`.
- The root auto-renders `SegmentedControlIndicator` as its first child when
  the caller passes none. The indicator is positioned from the vendor
  `--segmented-control-indicator-*` variables and shows only while an item is
  checked (`data-visible`); `followHover` is not exposed in v1.

## Slots

The vendor renders `data-slot="segmented-control"`, `segmented-control-item`
and `segmented-control-indicator`; the adapter passes no `data-slot` of its
own (Strategy A, spec §6.8).

## Consumers

- `features/bases/components/BaseSourcePicker.tsx` — exemplar, "Source".
- `components/file-picker/FilePicker.tsx` — kind switch, `size="sm"`.
- `features/kanban/components/KanbanSettings.tsx` — new-card position and
  lane width (numeric width mapped to string values at the seam).
- `features/calendar/components/EventFormDialog.tsx` — priority (replaces the
  pointer-to-nothing `<Label>`).
- `features/bases/components/ViewConfigPopover.tsx` — per-field select rows
  and the new-view layout picker.
