# Textarea adapter

`packages/ui/src/components/ui/textarea.tsx` wraps the vendor `Textarea` part
from `@ui-sdk/react/textarea`. It replaces the previous plain `<textarea>` and
shares the text-field idiom with `input.tsx`.

## Surface

```ts
interface TextareaProps
  extends Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    "onSubmit" | "value" | "defaultValue"
  > {
  ref?: React.Ref<HTMLTextAreaElement>;
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[] | null;
  onValueChange?: (
    value: string,
    details: ChangeDetails<InputValueChangeReason>,
  ) => void;
  controller?: InputController;
  autoResize?: boolean;
  submitShortcut?: "enter" | "mod+enter";
  onSubmit?: (value: string, details: TextareaSubmitDetails) => void;
  render?: PartRender<TextareaStateProps>;
}
```

- `details` is the vendor object forwarded verbatim: `reason` (`input-change`,
  `clear-press`, `reset`, `imperative`), `source`, `event`, `cancel()`.
  Calling `cancel()` reverts the uncontrolled edit.
- `controller` comes from `createInputController()`, re-exported by
  `./input` — the textarea does not duplicate the factory.
- `render` receives `{ filled, disabled, readOnly, required }` (`TextareaStateProps`).
- `autoResize` grows the field with its content (`field-sizing: content`).
- `submitShortcut="enter"` submits on plain Enter and leaves Shift+Enter alone;
  `"mod+enter"` requires the platform modifier.
- Native `onChange`, `value`/`defaultValue`, `ref` and every other textarea
  attribute pass through.

## Classes and geometry

Token-baked: `border-[var(--sat-layout-border)]`,
`text-[var(--sat-text-primary)]`, `placeholder:text-[var(--sat-text-muted)]`,
`--sat-state-danger` for invalid, `--sat-surface-3` for disabled. Geometry is
unchanged: `min-h-16`, `field-sizing-content`, `rounded-[var(--sat-radius-md)]`.

## Slots

The vendor renders `data-slot="textarea"`; the adapter passes no `data-slot`
prop (Strategy A, spec §6.8).

## Example

```tsx
const controller = createInputController();

<Textarea
  aria-label="Daily note"
  controller={controller}
  autoResize
  submitShortcut="mod+enter"
  onSubmit={(value) => save(value)}
  onValueChange={(value, details) => {
    if (value.length > 10_000) details.cancel();
  }}
/>
```

Behavioral coverage: `textarea.test.tsx` (slot and token classes, native
`onChange` harness, ref forwarding, `onValueChange` details and cancel,
controller read/write, `autoResize`, submit shortcut).
