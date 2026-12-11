# switch adapter

`packages/ui/src/components/ui/switch.tsx` wraps the vendor Switch root and thumb with Basalt tokens (ADR-0136).

## Surface

```ts
import {
  Switch,
  SwitchCheckedChangeReason,
  SwitchRootProps,
  SwitchStateProps,
  SwitchThumbProps,
  createSwitchController,
} from "@workspace/ui/components/ui/switch";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/switch.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
