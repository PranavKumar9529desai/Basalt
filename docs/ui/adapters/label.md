# Label adapter

`packages/ui/src/components/ui/label.tsx` wraps the vendor `Label` part from
`@ui-sdk/react/label` (ADR-0136). It replaces the previous plain `<label>`; the
vendor owns naming and activation behavior, the adapter owns the Basalt classes.

## Surface

```ts
import { Label } from "@workspace/ui/components/ui/label";

interface LabelProps extends React.ComponentProps<"label"> {
  render?: PartRender<Record<string, never>>;
}
```

- `render` uses the shared `PartRender` type from `popup-placement.ts`.
- All native label attributes (`htmlFor`, `id`, event handlers) pass through.
- Classes: `sat-type-compact font-medium text-[var(--sat-text-secondary)]` plus
  any `className` the caller merges.

## Behavior

- `htmlFor` names a native labelable control (`input`, `textarea`, `select`) and a
  press focuses or activates it.
- Wrapping a vendor control (`Checkbox.Root`, `Switch.Root`) names that control
  with the label text and toggles it on a press.
- The vendor also activates non-labelable controls, such as a slider thumb, and
  respects a control's own `aria-label` over the label text.
- A disabled control does not activate.

## Slots

The vendor renders `<label data-slot="label">`; the adapter passes no
`data-slot` of its own (Strategy A, spec §6.8).

## Example

```tsx
<Label htmlFor="note-title">Note title</Label>
<Input id="note-title" defaultValue="Untitled" />

<Label>
  <Checkbox.Root defaultChecked>
    <Checkbox.Indicator />
  </Checkbox.Root>{" "}
  Show hidden files
</Label>
```

Behavioral coverage: `label.test.tsx` (htmlFor naming, wrapped checkbox and
switch, disabled no-op, own-name precedence, `render`, standalone label).
