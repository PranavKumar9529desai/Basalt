import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from "../ui/alert-dialog";

export interface ConfirmDialogProps {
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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  confirmText,
  cancelLabel = "Cancel",
  variant = "default",
  onConfirm,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // A rejected action keeps the dialog open with its error; closing clears it
  // so the next open starts clean.
  useEffect(() => {
    if (!open) {
      setPending(false);
      setError(null);
    }
  }, [open]);

  const handleConfirm = async () => {
    setError(null);
    setPending(true);
    try {
      await onConfirm();
    } catch (caught) {
      setError(caught);
      // Re-throw so the vendor keeps the dialog open and marks the part pending
      // (and puts the reason in its own error state) until it settles.
      throw caught;
    } finally {
      setPending(false);
    }
  };

  const agentConfirm = confirmText ?? (variant === "destructive" ? description : undefined);

  return (
    <AlertDialog
      open={open}
      onOpenChange={onOpenChange}
      pendingAnnouncement={`${confirmLabel} in progress`}
    >
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
        {error !== null && (
          <output
            role="alert"
            className="sat-type-compact text-[var(--sat-state-danger)]"
          >
            {errorText(error)}
          </output>
        )}
        <AlertDialogClose>{cancelLabel}</AlertDialogClose>
        <AlertDialogClose
          value="confirm"
          variant={variant}
          data-agent-confirm={agentConfirm !== undefined ? agentConfirm : undefined}
          action={handleConfirm}
        >
          {pending ? "Working…" : confirmLabel}
        </AlertDialogClose>
      </AlertDialogContent>
    </AlertDialog>
  );
}
