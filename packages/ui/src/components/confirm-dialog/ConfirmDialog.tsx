import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";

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
  const generationRef = useRef(0);

  // Each open/close transition starts a new generation; closing clears local
  // state and opening clears any prior error so the next open starts clean.
  useEffect(() => {
    generationRef.current += 1;
    if (!open) {
      setPending(false);
    }
    setError(null);
  }, [open]);

  const handleConfirm = async () => {
    const generation = generationRef.current;
    const isCurrent = () => generationRef.current === generation;
    setError(null);
    setPending(true);
    try {
      await onConfirm();
    } catch (caught) {
      // Drop local state from a previous open generation (vendor pending
      // handling is unchanged: still re-throw below).
      if (isCurrent()) {
        setError(caught);
      }
      // Re-throw so the vendor keeps the dialog open and marks the part pending
      // (and puts the reason in its own error state) until it settles.
      throw caught;
    } finally {
      if (isCurrent()) {
        setPending(false);
      }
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
        <div className="-mx-4 -mb-4 flex flex-row justify-end gap-2 rounded-b-[var(--sat-radius-lg)] border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)]/50 p-4">
          <AlertDialogClose render={<Button variant="ghost" />}>
            {cancelLabel}
          </AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            variant={variant}
            render={
              <Button
                variant={variant === "destructive" ? "destructive" : "default"}
              />
            }
            data-agent-confirm={agentConfirm !== undefined ? agentConfirm : undefined}
            action={handleConfirm}
          >
            {pending ? "Working…" : confirmLabel}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
