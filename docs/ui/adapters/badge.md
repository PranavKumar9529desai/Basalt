# badge adapter

`packages/ui/src/components/ui/badge.tsx` is the Basalt Badge atom (custom styling, no vendor part) (ADR-0136).

## Surface

```ts
import {
  Badge,
} from "@workspace/ui/components/ui/badge";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/badge.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
