# accordion adapter

`packages/ui/src/components/ui/accordion.tsx` wraps the vendor Accordion root, item, header, trigger and panel parts, baking Basalt tokens and motion (ADR-0136).

## Surface

```ts
import {
  Accordion,
  AccordionHeader,
  AccordionHeaderProps,
  AccordionItem,
  AccordionItemProps,
  AccordionItemStateProps,
  AccordionPanel,
  AccordionPanelProps,
  AccordionProps,
  AccordionStateProps,
  AccordionTrigger,
  AccordionTriggerProps,
  AccordionValueChangeReason,
  createAccordionController,
} from "@workspace/ui/components/ui/accordion";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/accordion.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
