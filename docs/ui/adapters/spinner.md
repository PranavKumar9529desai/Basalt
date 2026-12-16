# spinner adapter

`packages/ui/src/components/ui/spinner.tsx` is the custom ring spinner atom (ADR-0136).

## Surface

```ts
import {
  Spinner,
  SpinnerProps,
} from "@workspace/ui/components/ui/spinner";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/spinner.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
