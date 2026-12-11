# scroll-area adapter

`packages/ui/src/components/ui/scroll-area.tsx` wraps the vendor ScrollArea with Basalt scrollbar styling (ADR-0136).

## Surface

```ts
import {
  ScrollArea,
  ScrollAreaProps,
  ScrollAreaStateProps,
  ScrollAreaVisibility,
  ScrollBarProps,
  createScrollAreaController,
} from "@workspace/ui/components/ui/scroll-area";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/scroll-area.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
