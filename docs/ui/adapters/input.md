# input adapter

`packages/ui/src/components/ui/input.tsx` wraps the vendor Input plus the InputGroup and InputClear composition parts (ADR-0136).

## Surface

```ts
import {
  Input,
  InputClear,
  InputClearProps,
  InputGroup,
  InputGroupProps,
  InputGroupSize,
  InputProps,
  InputStateProps,
  InputValueChangeReason,
  createInputController,
} from "@workspace/ui/components/ui/input";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/input.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
