# separator adapter

`packages/ui/src/components/ui/separator.tsx` wraps the vendor Separator (ADR-0136).

## Surface

```ts
import {
  Separator,
  SeparatorProps,
  SeparatorStateProps,
} from "@workspace/ui/components/ui/separator";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/separator.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
