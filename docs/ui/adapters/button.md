# button adapter

`packages/ui/src/components/ui/button.tsx` wraps the vendor Button and UnstyledButton, owning the Basalt variant and size geometry (ADR-0136).

## Surface

```ts
import {
  Button,
  ButtonProps,
  ButtonStateProps,
  UnstyledButton,
  UnstyledButtonProps,
} from "@workspace/ui/components/ui/button";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/button.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
