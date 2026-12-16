# tabs adapter

`packages/ui/src/components/ui/tabs.tsx` wraps the vendor Tabs list, trigger and indicator parts (ADR-0136).

## Surface

```ts
import {
  Tabs,
  TabsIndicator,
  TabsIndicatorProps,
  TabsIndicatorStateProps,
  TabsList,
  TabsListProps,
  TabsListStateProps,
  TabsProps,
  TabsStateProps,
  TabsTrigger,
  TabsTriggerProps,
  TabsTriggerStateProps,
  TabsValueChangeReason,
  createTabsController,
} from "@workspace/ui/components/ui/tabs";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/tabs.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
