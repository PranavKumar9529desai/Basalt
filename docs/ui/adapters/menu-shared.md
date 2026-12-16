# menu-shared adapter

`packages/ui/src/components/ui/menu-shared.tsx` holds the menu adapter pieces shared by dropdown-menu and context-menu (internal implementation module, still publicly reachable through the export map) (ADR-0136).

## Surface

```ts
import {
  MenuCheckboxItemAdapter,
  MenuCheckboxItemAdapterProps,
  MenuCheckedChangeDetails,
  MenuContentAdapter,
  MenuContentAdapterProps,
  MenuGroupAdapter,
  MenuGroupAdapterProps,
  MenuItemAdapter,
  MenuItemAdapterProps,
  MenuLabelAdapter,
  MenuLabelAdapterProps,
  MenuOpenChangeDetails,
  MenuOpenChangeReason,
  MenuRadioGroupAdapter,
  MenuRadioGroupAdapterProps,
  MenuRadioItemAdapter,
  MenuRadioItemAdapterProps,
  MenuRootAdapter,
  MenuRootAdapterProps,
  MenuSeparatorAdapter,
  MenuSeparatorAdapterProps,
  MenuShortcutAdapter,
  MenuShortcutAdapterProps,
  MenuSubAdapter,
  MenuSubAdapterProps,
  MenuSubContentAdapter,
  MenuSubTriggerAdapter,
  MenuSubTriggerAdapterProps,
  MenuTriggerStateProps,
  MenuValueChangeDetails,
} from "@workspace/ui/components/ui/menu-shared";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives with its consumers
  (`dropdown-menu.test.tsx`, `context-menu.test.tsx`).

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
