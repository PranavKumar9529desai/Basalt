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
  createAlertDialogController,
  createConfirm,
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
  onConfirm: () => void | Promise<unknown>;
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
- `createAlertDialogController` and `createConfirm` are re-exported from the
  vendor. `createConfirm().controller` works with a caller's own
  `AlertDialog`; the shared `confirm()` helper still needs an
  `OverlayHost`, which Basalt does not mount.

## Confirm gating (`data-agent-confirm`)

- `data-agent-confirm={confirmText ?? (variant==="destructive" ? description : undefined)}`
- Exact strings from the confirm-gating ticket (T05/T14) are preserved
  verbatim; no string changes across the migration.
- Destructive variant gates with the description sentence; default variant
  is ungated unless `confirmText` is provided explicitly.
- `AlertDialogClose` itself defaults `data-agent-confirm="Destructive action"`
  when `variant="destructive"` and the caller passes no explicit string; an
  explicit `data-agent-confirm` always wins.
- Overlays (`Overlays.tsx:255`), `TagDialogs` (merge/rename/delete), and
  `FileRecoveryModal` (`FileRecoveryModal.tsx:199`) all pass `onConfirm`
  handlers that return promises; the `AlertDialogClose` `action` prop
  manages `data-pending`/`aria-busy`/`aria-disabled` during pending time.

## Components

- `AlertDialog` — root modal dialog (always modal, outside press refused,
  Escape closes, focus on Cancel); `pendingAnnouncement` is forwarded.
- `AlertDialogBackdrop` — dims the page behind the dialog
- `AlertDialogContent` — dialog content area with shared classes
  (`bg-[var(--sat-surface-2)]`, `sm:max-w-[400px]`, etc.)
- `AlertDialogTitle` — question, rendered as `h2`
- `AlertDialogDescription` — what agreeing does, rendered as `p`
- `AlertDialogClose` — action button; `value="confirm"` for agree,
  plain for cancel; `action` prop runs before close; Promise keeps dialog
  open while pending; vendor `data-pending`/`aria-busy`/`aria-disabled`
  during pending; rejection keeps dialog open. Adds `variant` (destructive
  button classes + default gate) and `render` (`{pending, error}` state).

## Pending and error contract

`ConfirmDialog` owns the person-facing pending/error UI on top of the vendor
state machine:

- While its `onConfirm` promise is pending, the confirm button reads
  `"Working…"` and carries `data-pending`, `aria-busy="true"`, and
  `aria-disabled="true"`; Cancel and Escape cannot close the dialog.
- A rejection keeps the dialog open and renders
  `<output role="alert">{error instanceof Error ? error.message : String(error)}</output>`
  under the description. Resolving closes the dialog (the action's close
  reason is `"action"`, with `returnValue="confirm"`).
- Closing resets the local error so the next open starts clean.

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
    if (!ok) throw new Error("Delete failed");
    onRestored?.(path);
  }}
/>
```

A resolved action closes the dialog; a thrown error keeps it open and shows
the message inline, so callers must throw on failure instead of closing
manually.
