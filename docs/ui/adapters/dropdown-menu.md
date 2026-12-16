# dropdown-menu adapter

`packages/ui/src/components/ui/dropdown-menu.tsx` wraps the vendor dropdown-menu parts through the shared menu adapters (ADR-0136).

## Surface

```ts
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuCheckedChangeDetails,
  MenuOpenChangeDetails,
  MenuOpenChangeReason,
  MenuValueChangeDetails,
  createMenuController,
} from "@workspace/ui/components/ui/dropdown-menu";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/dropdown-menu.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
