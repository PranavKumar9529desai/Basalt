# tooltip adapter

`packages/ui/src/components/ui/tooltip.tsx` wraps the vendor Tooltip trigger and content (no provider; ui-sdk needs none) (ADR-0136).

## Surface

```ts
import {
  Tooltip,
  TooltipContent,
  TooltipContentProps,
  TooltipContentStateProps,
  TooltipOpenChangeReason,
  TooltipProps,
  TooltipTrigger,
  TooltipTriggerProps,
  TooltipTriggerStateProps,
  createTooltipController,
} from "@workspace/ui/components/ui/tooltip";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/tooltip.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
