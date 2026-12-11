# dialog-frame adapter

`packages/ui/src/components/ui/dialog-frame.tsx` is the styled dialog shell (header and footer frame) built on top of Dialog (ADR-0136).

## Surface

```ts
import {
  DialogFrame,
  DialogFrameProps,
} from "@workspace/ui/components/ui/dialog-frame";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/dialog-frame.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
