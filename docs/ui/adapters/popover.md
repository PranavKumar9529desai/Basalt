# popover adapter

`packages/ui/src/components/ui/popover.tsx` wraps the vendor Popover trigger and content on top of the shared popup surface (ADR-0136).

## Surface

```ts
import {
  Popover,
  PopoverContent,
  PopoverContentProps,
  PopoverOpenChangeDetails,
  PopoverOpenChangeReason,
  PopoverProps,
  PopoverTrigger,
  PopoverTriggerProps,
  PopoverTriggerStateProps,
  createPopoverController,
} from "@workspace/ui/components/ui/popover";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/popover.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
