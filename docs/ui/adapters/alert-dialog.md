# AlertDialog adapter

`packages/ui/src/components/ui/alert-dialog.tsx` wraps the vendor
`@ui-sdk/react/alert-dialog` parts (ADR-0136). It replaces the previous
hand-built `Dialog`/`DialogFrame` confirm flow in `ConfirmDialog.tsx`.

## Surface

```ts
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from "@workspace/ui/components/ui/alert-dialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmText?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  onConfirm: () => void | Promise<void>;
}
```

- The adapter uses vendor `AlertDialog` parts (`AlertDialogBackdrop`,
  `AlertDialogContent`, `AlertDialogTitle`, `AlertDialogDescription`,
  `AlertDialogClose`) from `@ui-sdk/react/alert-dialog`.
- `ConfirmDialog.tsx` consumes these parts instead of hand-building on
  `Dialog`/`DialogFrame`/`Button`.
- All `@ui-sdk/react` primitives live in adapter modules under
  `packages/ui/src/components/ui/` (ADR-0130, ADR-0136).
- The vendor `AlertDialog` is always modal, never closes on outside press,
  and focuses on Cancel on open — matching Basalt's confirmed dialog
  behavior.

## Confirm gating (`data-agent-confirm`)

- `data-agent-confirm={confirmText ?? (variant==="destructive" ? description : undefined)}`
- Exact strings from the confirm-gating ticket (T05/T14) are preserved
  verbatim; no string changes across the migration.
- Destructive variant gates with the description sentence; default variant
  is ungated unless `confirmText` is provided explicitly.
- Overlays (`Overlays.tsx:255`), `TagDialogs` (merge/rename/delete), and
  `FileRecoveryModal` (`FileRecoveryModal.tsx:199`) all pass `onConfirm`
  handlers that return promises; the `AlertDialogClose` `action` prop
  manages `data-pending`/`aria-busy`/`aria-disabled` during pending time.

## Components

- `AlertDialog` — root modal dialog (always modal, outside press refused,
  Escape closes, focus on Cancel)
- `AlertDialogBackdrop` — dims the page behind the dialog
- `AlertDialogContent` — dialog content area with shared classes
  (`bg-[var(--sat-surface-2)]`, `sm:max-w-[560px]`, etc.)
- `AlertDialogTitle` — question, rendered as `h2`
- `AlertDialogDescription` — what agreeing does, rendered as `p`
- `AlertDialogClose` — action button; `value="confirm"` for agree,
  plain for cancel; `action` prop runs before close; Promise keeps dialog
  open while pending; `data-pending`/`aria-busy`/`aria-disabled` during
  pending; rejection keeps dialog open with inline error

## Behavior contrasts

| Behavior | Vendor (`@ui-sdk/react/alert-dialog`) | Basalt before T19 |
|---|---|---|
| Outside press closes | Never (modal) | Hand-rolled, variable |
| Escape closes | Yes, returns focus to trigger | Variable |
| Focus on open | On Cancel | Variable |
| Pending state on action | `data-pending`/`aria-busy`/`aria-disabled` | Not present |
| Rejection keeps open | Yes, with inline error | Not present |

## Example

```tsx
<ConfirmDialog
  open={confirmOpen}
  onOpenChange={setConfirmOpen}
  title="Delete this?"
  description="This permanently deletes the item."
  confirmLabel="Delete"
  variant="destructive"
  confirmText="Deletes the item permanently"
  onConfirm={async () => {
    const ok = await deleteItem();
    if (ok) onRestored?.(path);
    setConfirmOpen(false);
  }}
/>
```