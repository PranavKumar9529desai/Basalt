# checkbox adapter

`packages/ui/src/components/ui/checkbox.tsx` wraps the vendor Checkbox root and indicator with Basalt tokens (ADR-0136).

## Surface

```ts
import {
  Checkbox,
  CheckboxCheckedChangeReason,
  CheckboxIndicatorProps,
  CheckboxRootProps,
  CheckboxStateProps,
  createCheckboxController,
} from "@workspace/ui/components/ui/checkbox";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/checkbox.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
