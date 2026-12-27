import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
} from "../ui/vanilla-primitive";
import { mountSlot, type MountedSlot } from "../ui/vanilla-primitive/shared";
import { cn } from "../../lib/utils";

export interface ConfirmDialogOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmText?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  /** Optional supplementary DOM mounted between the description and error output. */
  extraContent?: HTMLElement | null;
  onConfirm: () => void | Promise<unknown>;
}

export interface ConfirmDialogHandle {
  update(next: Partial<ConfirmDialogOptions>): void;
  destroy(): void;
}

const DIALOG_CONTENT_CLASS =
  "bg-[var(--sat-surface-2)] data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-closed:fill-mode-both grid max-h-[85vh] max-w-[calc(100%-2rem)] gap-4 overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] p-4 sat-type-body duration-100 sm:max-w-[400px] fixed top-1/2 left-1/2 w-full -translate-x-1/2 -translate-y-1/2 outline-hidden flex flex-col";

const DIALOG_OVERLAY_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:fill-mode-both bg-[var(--sat-overlay-scrim)] duration-100 fixed inset-0 isolate";

const GHOST_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-clip-padding px-3 sat-type-body font-normal whitespace-nowrap text-[var(--sat-text-secondary)] transition-all outline-hidden hover:bg-transparent hover:text-[var(--sat-text-primary)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/50 disabled:pointer-events-none disabled:opacity-50";

const PRIMARY_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-[var(--sat-accent-fill)] px-3 sat-type-body font-normal whitespace-nowrap text-[var(--sat-text-inverse)] transition-all outline-hidden hover:opacity-90 focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/50 disabled:pointer-events-none disabled:opacity-50";

const DESTRUCTIVE_BUTTON_CLASS =
  "inline-flex h-[30px] min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-transparent bg-[var(--sat-state-danger)] px-3 sat-type-body font-normal whitespace-nowrap text-[var(--sat-text-inverse)] transition-all outline-hidden hover:opacity-90 focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/50 disabled:pointer-events-none disabled:opacity-50";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Native imperative alert-dialog surface for confirmations (ADR-0151). The
 * caller owns `open`; the pending action keeps the dialog open and surfaces a
 * rejected action inline until the next press or open generation.
 */
export function mountConfirmDialog(
  initial: ConfirmDialogOptions,
): ConfirmDialogHandle {
  let current: ConfirmDialogOptions = { ...initial };
  let destroyed = false;
  let generation = 0;
  let pending = false;
  let error: unknown = null;
  let footerEl: HTMLDivElement | null = null;
  let errorEl: HTMLOutputElement | null = null;
  let cancelButton: VanillaControl<VanillaButtonOptions> | null = null;
  let confirmButton: VanillaControl<VanillaButtonOptions> | null = null;
  let open = false;
  let titleEl: HTMLHeadingElement | null = null;
  let descriptionEl: HTMLParagraphElement | null = null;
  let extraHostEl: HTMLDivElement | null = null;
  let titleMount: MountedSlot | null = null;
  let descriptionMount: MountedSlot | null = null;
  let contentKeydown: ((event: Event) => void) | null = null;

  const emitOpenChange = (next: boolean): void => {
    current.onOpenChange(next);
  };

  const agentConfirm = (): string | undefined => {
    if (current.confirmText !== undefined) return current.confirmText;
    return current.variant === "destructive" ? current.description : undefined;
  };

  const confirmTextFor = (): string =>
    current.confirmLabel ??
    (current.variant === "destructive" ? "Delete" : "Confirm");

  const syncDialogAttributes = (): void => {
    dialog.update({
      className: cn(DIALOG_CONTENT_CLASS, "flex flex-col overflow-hidden"),
      overlayClassName: DIALOG_OVERLAY_CLASS,
      contentAttributes: {
        role: "alertdialog",
        "aria-label": current.title,
        "data-slot": "alert-dialog-content",
      },
      overlayAttributes: { "data-slot": "dialog-backdrop" },
    });
  };

  const renderError = (): void => {
    if (!errorEl) return;
    if (error === null) {
      errorEl.textContent = "";
      errorEl.hidden = true;
      return;
    }
    errorEl.textContent = errorText(error);
    errorEl.hidden = false;
  };

  const updateButtonLabels = (): void => {
    if (cancelButton) {
      cancelButton.element.textContent = current.cancelLabel ?? "Cancel";
    }
    if (confirmButton) {
      const label = pending ? "Working…" : confirmTextFor();
      confirmButton.element.textContent = label;
      confirmButton.update({
        className:
          current.variant === "destructive"
            ? DESTRUCTIVE_BUTTON_CLASS
            : PRIMARY_BUTTON_CLASS,
        disabled: pending,
        attributes: {
          ...(agentConfirm() !== undefined
            ? { "data-agent-confirm": agentConfirm() }
            : {}),
          ...(pending
            ? {
                "data-pending": "",
                "aria-busy": "true",
                "aria-disabled": "true",
              }
            : {}),
        },
      });
    }
  };

  const teardownContent = (): void => {
    if (contentKeydown) {
      dialog.content[0]?.removeEventListener("keydown", contentKeydown);
      contentKeydown = null;
    }
    titleMount?.destroy();
    titleMount = null;
    descriptionMount?.destroy();
    descriptionMount = null;
    cancelButton?.destroy();
    cancelButton = null;
    confirmButton?.destroy();
    confirmButton = null;
    footerEl = null;
    errorEl = null;
    titleEl = null;
    descriptionEl = null;
    extraHostEl = null;
  };

  const handleCancel = (): void => {
    if (pending) return;
    error = null;
    emitOpenChange(false);
  };

  const handleConfirm = async (): Promise<void> => {
    if (pending) return;
    const pressedGeneration = generation;
    error = null;
    pending = true;
    renderError();
    updateButtonLabels();
    try {
      await current.onConfirm();
      if (destroyed || generation !== pressedGeneration) return;
      pending = false;
      error = null;
      renderError();
      updateButtonLabels();
      emitOpenChange(false);
    } catch (caught) {
      if (destroyed || generation !== pressedGeneration) return;
      pending = false;
      error = caught;
      renderError();
      updateButtonLabels();
    }
  };

  const renderExtraContent = (): void => {
    if (!extraHostEl) return;
    const node = current.extraContent ?? null;
    if (!node) {
      if (extraHostEl.firstChild) extraHostEl.replaceChildren();
      extraHostEl.hidden = true;
      return;
    }
    if (extraHostEl.firstChild !== node || extraHostEl.childNodes.length !== 1) {
      extraHostEl.replaceChildren(node);
    }
    extraHostEl.hidden = false;
  };

  const mountContent = (content: HTMLDivElement): void => {
    teardownContent();
    content.replaceChildren();
    contentKeydown = (event: Event) => {
      const key = (event as KeyboardEvent).key;
      if (key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!pending) emitOpenChange(false);
    };
    content.addEventListener("keydown", contentKeydown);

    titleEl = document.createElement("h2");
    titleEl.className = "sat-type-title leading-none font-medium";
    titleEl.textContent = current.title;
    titleMount = mountSlot(dialog.instance, "title", {}, titleEl, () => ({
      className: "sat-type-title leading-none font-medium",
    }));

    descriptionEl = document.createElement("p");
    descriptionEl.className =
      "min-h-0 overflow-y-auto sat-type-body text-[var(--sat-text-muted)]";
    descriptionEl.textContent = current.description;
    descriptionMount = mountSlot(
      dialog.instance,
      "description",
      {},
      descriptionEl,
      () => ({
        className:
          "min-h-0 overflow-y-auto sat-type-body text-[var(--sat-text-muted)]",
      }),
    );

    extraHostEl = document.createElement("div");
    extraHostEl.setAttribute("data-slot", "dialog-extra");
    extraHostEl.hidden = true;

    errorEl = document.createElement("output");
    errorEl.setAttribute("role", "alert");
    errorEl.className = "sat-type-compact text-[var(--sat-state-danger)]";

    footerEl = document.createElement("div");
    footerEl.setAttribute("data-slot", "dialog-footer");
    footerEl.className =
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end";

    const cancel = mountVanillaButton({
      type: "button",
      className: GHOST_BUTTON_CLASS,
      onClick: handleCancel,
    });
    cancel.element.textContent = current.cancelLabel ?? "Cancel";
    cancelButton = cancel;

    const confirm = mountVanillaButton({
      type: "button",
      className:
        current.variant === "destructive"
          ? DESTRUCTIVE_BUTTON_CLASS
          : PRIMARY_BUTTON_CLASS,
      onClick: () => {
        void handleConfirm();
      },
    });
    confirmButton = confirm;
    updateButtonLabels();

    footerEl.append(cancel.element, confirm.element);
    content.append(titleEl, descriptionEl, extraHostEl, errorEl, footerEl);
    renderExtraContent();
    renderError();
  };

  let dialog!: VanillaDialog;
  dialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: cn(DIALOG_CONTENT_CLASS, "flex flex-col overflow-hidden"),
    overlayClassName: DIALOG_OVERLAY_CLASS,
    contentAttributes: {
      role: "alertdialog",
      "aria-label": current.title,
      "data-slot": "alert-dialog-content",
    },
    overlayAttributes: { "data-slot": "dialog-backdrop" },
    onOpenChange: (next) => {
      if (destroyed) return;
      if (!next) {
        if (pending) return;
        emitOpenChange(false);
        return;
      }
      emitOpenChange(true);
    },
    onContentChange: (content) => {
      if (content) mountContent(content);
      else teardownContent();
    },
  });

  const syncOpen = (nextOpen: boolean): void => {
    if (destroyed || nextOpen === open) return;
    open = nextOpen;
    generation += 1;
    if (!nextOpen) {
      pending = false;
    }
    error = null;
    renderError();
    updateButtonLabels();
    dialog.setOpen(nextOpen);
  };

  const syncProps = (): void => {
    if (destroyed) return;
    syncDialogAttributes();
    if (titleEl) titleEl.textContent = current.title;
    if (descriptionEl) descriptionEl.textContent = current.description;
    renderExtraContent();
    renderError();
    updateButtonLabels();
    syncOpen(current.open);
  };

  syncOpen(current.open);
  renderError();

  return {
    update(next) {
      if (destroyed) return;
      const nextOpen = next.open ?? current.open;
      current = { ...current, ...next };
      if (next.open !== undefined && nextOpen !== open) {
        syncOpen(nextOpen);
      }
      syncProps();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      dialog.destroy();
      teardownContent();
    },
  };
}
