import {
  AlertDialog as VAlertDialog,
  AlertDialogBackdrop as VAlertDialogBackdrop,
  AlertDialogClose as VAlertDialogClose,
  AlertDialogContent as VAlertDialogContent,
  AlertDialogTitle as VAlertDialogTitle,
  AlertDialogDescription as VAlertDialogDescription,
  createAlertDialogController,
  createConfirm,
  type AlertDialogOptions,
} from "@ui-sdk/react/alert-dialog";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { PartRender } from "./popup-placement";

export interface AlertDialogStateProps {
  open: boolean;
  modal: boolean | "trap-focus";
  nested: boolean;
  nestedOpen: boolean;
  stack: number;
  payload: unknown;
  pending: boolean;
  presentation: "dialog" | "sheet";
}

export interface AlertDialogCloseStateProps {
  pending: boolean;
  error: unknown;
}

export interface AlertDialogContentProps {
  initialFocus?: "auto" | "content" | "none" | HTMLElement | (() => HTMLElement | null | undefined);
  finalFocus?: "trigger" | "none" | HTMLElement | (() => HTMLElement | null | undefined);
  keepMounted?: boolean;
  inline?: boolean;
  render?: PartRender<AlertDialogStateProps>;
  children?: React.ReactNode;
}

export interface AlertDialogCloseProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  value?: string;
  action?: (event: Event | undefined, details: { source: string }) => unknown;
  variant?: "default" | "destructive";
  render?: PartRender<AlertDialogCloseStateProps>;
  "data-agent-confirm"?: string;
  children?: React.ReactNode;
}

const ALERT_DIALOG_CLOSE_CLASS =
  "inline-flex items-center justify-center rounded-[5px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] sat-type-body hover:bg-[var(--sat-surface-3)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]";

// Mirrors the Button destructive variant so a destructive confirm is not a grey button.
const ALERT_DIALOG_CLOSE_DESTRUCTIVE_CLASS =
  "border-[var(--sat-state-danger)] bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:bg-[var(--sat-state-danger)]/90";

export function AlertDialog({
  open,
  onOpenChange,
  ...props
}: AlertDialogOptions & {
  open: boolean;
  onOpenChange: (open: boolean, details: { reason: string; returnValue?: string }) => void;
  children?: React.ReactNode;
}) {
  return (
    <VAlertDialog
      open={open}
      onOpenChange={(next, details) => onOpenChange(next, details)}
      {...props}
    />
  );
}

export function AlertDialogBackdrop({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  className?: string;
}) {
  return (
    <VAlertDialogBackdrop
      className={cn(
        "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-both bg-[var(--sat-overlay-scrim)] duration-100 fixed inset-0 isolate",
        className,
      )}
      {...props}
    />
  );
}

export function AlertDialogContent({
  initialFocus,
  finalFocus,
  keepMounted,
  inline,
  render,
  className,
  children,
  ...props
}: AlertDialogContentProps & {
  className?: string;
}) {
  return (
    <VAlertDialogContent
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      keepMounted={keepMounted}
      inline={inline}
      render={render}
      className={cn(
        "bg-[var(--sat-surface-2)] data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-closed:fill-mode-both grid max-h-[85vh] max-w-[calc(100%-2rem)] gap-4 overflow-auto rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] p-4 sat-type-body duration-100 sm:max-w-[400px] fixed top-1/2 left-1/2 w-full -translate-x-1/2 -translate-y-1/2 outline-hidden",
        className,
      )}
      {...props}
    >
      {children}
    </VAlertDialogContent>
  );
}

export function AlertDialogTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & {
  className?: string;
}) {
  return (
    <VAlertDialogTitle
      className={cn("sat-type-title leading-none font-medium", className)}
      {...props}
    />
  );
}

export function AlertDialogDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement> & {
  className?: string;
}) {
  return (
    <VAlertDialogDescription
      className={cn(
        "text-[var(--sat-text-muted)] *:[a]:hover:text-[var(--sat-text-primary)] sat-type-body *:[a]:underline *:[a]:underline-offset-3",
        className,
      )}
      {...props}
    />
  );
}

export function AlertDialogClose({
  value,
  action,
  variant = "default",
  render,
  className,
  children,
  "data-agent-confirm": dataAgentConfirm,
  ...props
}: AlertDialogCloseProps) {
  const agentConfirm =
    dataAgentConfirm ??
    (variant === "destructive" ? "Destructive action" : undefined);
  return (
    <VAlertDialogClose
      value={value}
      action={action}
      render={render}
      className={cn(
        ALERT_DIALOG_CLOSE_CLASS,
        variant === "destructive" && ALERT_DIALOG_CLOSE_DESTRUCTIVE_CLASS,
        className,
      )}
      {...props}
      {...(agentConfirm !== undefined ? { "data-agent-confirm": agentConfirm } : {})}
    >
      {children}
    </VAlertDialogClose>
  );
}

export { createAlertDialogController, createConfirm };
