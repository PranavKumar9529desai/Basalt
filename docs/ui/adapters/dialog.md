# dialog adapter

`packages/ui/src/components/ui/dialog.tsx` wraps the vendor dialog parts (trigger, content, title, description, close) with Basalt focus handling (ADR-0136).

## Surface

```ts
import {
  Dialog,
  DialogClose,
  DialogCloseProps,
  DialogContent,
  DialogContentProps,
  DialogContentStateProps,
  DialogDescription,
  DialogDescriptionProps,
  DialogFinalFocus,
  DialogFooter,
  DialogHeader,
  DialogInitialFocus,
  DialogOpenChangeDetails,
  DialogOpenChangeReason,
  DialogProps,
  DialogTitle,
  DialogTitleProps,
  createDialogController,
} from "@workspace/ui/components/ui/dialog";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/dialog.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
