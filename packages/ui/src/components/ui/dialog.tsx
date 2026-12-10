import { Icon } from "@workspace/ui/components/icons";
import {
  Dialog as DialogPrimitive,
  DialogBackdrop as DialogBackdropPrimitive,
  DialogClose as DialogClosePrimitive,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger as DialogTriggerPrimitive,
} from "@ui-sdk/react/dialog";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

export type DialogOpenChangeReason =
  | "trigger-press"
  | "close-press"
  | "outside-press"
  | "escape-key"
  | "parent-close"
  | "back"
  | "action"
  | "shortcut"
  | "swipe"
  | "imperative";

export interface DialogOpenChangeDetails {
  reason: DialogOpenChangeReason;
  returnValue?: string;
}

export interface DialogProps {
  open?: boolean;
  defaultOpen?: boolean;
  modal?: boolean | "trap-focus";
  onOpenChange?: (open: boolean, details: DialogOpenChangeDetails) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  children?: React.ReactNode;
}

const DialogModalContext =
  React.createContext<boolean | "trap-focus">(true);

function Dialog({
  modal = true,
  onOpenChange,
  ...props
}: DialogProps) {
  return (
    <DialogModalContext.Provider value={modal}>
      <DialogPrimitive
        modal={modal}
        onOpenChange={
          onOpenChange
            ? (next, details) =>
                onOpenChange(next, {
                  reason: details.reason,
                  returnValue: details.returnValue,
                })
            : undefined
        }
        {...props}
      />
    </DialogModalContext.Provider>
  );
}

type PartRender<State> =
  | React.ReactElement
  | ((props: Record<string, unknown>, state: State) => React.ReactElement);

interface DialogTriggerStateProps {
  open: boolean;
  disabled: boolean;
}

export interface DialogTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  focusableWhenDisabled?: boolean;
  render?: PartRender<DialogTriggerStateProps>;
  children?: React.ReactNode;
}

function DialogTrigger({ ...props }: DialogTriggerProps) {
  return (
    <DialogTriggerPrimitive data-slot="dialog-trigger" {...props} />
  );
}

interface DialogCloseStateProps {
  pending: boolean;
  error: unknown;
}

export interface DialogCloseProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  value?: string;
  render?: PartRender<DialogCloseStateProps>;
  children?: React.ReactNode;
}

function DialogClose({ ...props }: DialogCloseProps) {
  return <DialogClosePrimitive data-slot="dialog-close" {...props} />;
}

export type DialogInitialFocus =
  | "auto"
  | "content"
  | "none"
  | (string & {})
  | HTMLElement
  | (() => HTMLElement | null | undefined);

export type DialogFinalFocus =
  | "trigger"
  | "none"
  | (string & {})
  | HTMLElement
  | (() => HTMLElement | null | undefined);

export interface DialogContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  showCloseButton?: boolean;
  /** Styling for the backdrop scrim — e.g. keep a modal's legacy darkness. */
  overlayClassName?: string;
  initialFocus?: DialogInitialFocus;
  finalFocus?: DialogFinalFocus;
  keepMounted?: boolean;
  children?: React.ReactNode;
}

const DIALOG_OVERLAY_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-both bg-[var(--sat-overlay-scrim)] duration-100 fixed inset-0 isolate";

const DIALOG_CONTENT_CLASS =
  "bg-[var(--sat-surface-1)] data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-closed:fill-mode-both grid max-h-[85vh] max-w-[calc(100%-2rem)] gap-4 overflow-auto rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] p-4 sat-type-body duration-100 sm:max-w-[560px] fixed top-1/2 left-1/2 w-full -translate-x-1/2 -translate-y-1/2 outline-hidden";

function DialogContent({
  className,
  children,
  showCloseButton = true,
  overlayClassName,
  initialFocus,
  finalFocus,
  keepMounted,
  ...props
}: DialogContentProps) {
  const modal = React.useContext(DialogModalContext);
  return (
    <>
      {modal !== false && (
        <DialogBackdropPrimitive
          data-slot="dialog-overlay"
          className={cn(DIALOG_OVERLAY_CLASS, overlayClassName)}
        />
      )}
      <DialogContentPrimitive
        data-slot="dialog-content"
        initialFocus={initialFocus}
        finalFocus={finalFocus}
        keepMounted={keepMounted}
        className={cn(DIALOG_CONTENT_CLASS, className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClose
            render={
              <Button
                variant="ghost"
                className="absolute top-2 right-2"
                size="icon-sm"
              />
            }
          >
            <Icon name="x" />
            <span className="sr-only">Close</span>
          </DialogClose>
        )}
      </DialogContentPrimitive>
    </>
  );
}

function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("gap-2 flex flex-col", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "bg-muted/50 -mx-4 -mb-4 rounded-b-xl border-t border-[var(--sat-layout-border)] p-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogClose render={<Button variant="outline" />}>
          Close
        </DialogClose>
      )}
    </div>
  );
}

export interface DialogTitleProps
  extends Omit<React.HTMLAttributes<HTMLHeadingElement>, "children"> {
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: Record<string, never>,
      ) => React.ReactElement);
  children?: React.ReactNode;
}

function DialogTitle({ className, ...props }: DialogTitleProps) {
  return (
    <DialogTitlePrimitive
      data-slot="dialog-title"
      className={cn("sat-type-title leading-none font-medium", className)}
      {...props}
    />
  );
}

export interface DialogDescriptionProps
  extends Omit<React.HTMLAttributes<HTMLParagraphElement>, "children"> {
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: Record<string, never>,
      ) => React.ReactElement);
  children?: React.ReactNode;
}

function DialogDescription({
  className,
  ...props
}: DialogDescriptionProps) {
  return (
    <DialogDescriptionPrimitive
      data-slot="dialog-description"
      className={cn(
        "text-muted-foreground *:[a]:hover:text-foreground sat-type-body *:[a]:underline *:[a]:underline-offset-3",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};
