import { createIconSvg } from "@workspace/icons";
import { cn } from "../../lib/utils";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "../ui/vanilla-primitive";

export interface RecoveryToastOptions {
  fileName: string;
  onOpen: () => void;
  onDismiss: () => void;
  className?: string;
}

export interface RecoveryToastHandle {
  update(next: Partial<RecoveryToastOptions>): void;
  destroy(): void;
}

/**
 * Native post-restore toast (ADR-0151): names the restored note, offers Open,
 * and delegates dismissal to the caller.
 */
export function mountRecoveryToast(
  host: HTMLElement,
  initial: RecoveryToastOptions,
): RecoveryToastHandle {
  let current: RecoveryToastOptions = { ...initial };
  let destroyed = false;

  const topRow = document.createElement("div");
  topRow.className = "flex items-start justify-between gap-2";
  const textCol = document.createElement("div");
  textCol.className = "flex min-w-0 flex-col";
  const headingEl = document.createElement("span");
  headingEl.className =
    "truncate sat-type-compact font-semibold text-[var(--sat-text-primary)]";
  const descEl = document.createElement("span");
  descEl.className =
    "mt-0.5 sat-type-label leading-tight text-[var(--sat-text-muted)]";
  descEl.textContent = "It is back in its original location.";
  textCol.append(headingEl, descEl);

  const dismissButton: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Dismiss",
    className:
      "inline-flex size-6 shrink-0 items-center justify-center rounded-[min(var(--radius-md),10px)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => current.onDismiss(),
  });
  const closeIcon = createIconSvg("x", { size: 14, stroke: 2 });
  if (closeIcon) {
    closeIcon.setAttribute("aria-hidden", "true");
    dismissButton.element.appendChild(closeIcon);
  }
  topRow.append(textCol, dismissButton.element);

  const actionRow = document.createElement("div");
  actionRow.className = "mt-2 flex justify-end";
  const openButton: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-[var(--sat-accent-fill)] px-3 sat-type-body text-[var(--sat-text-on-accent)] hover:brightness-110",
    onClick: () => current.onOpen(),
  });
  openButton.element.textContent = "Open";
  actionRow.appendChild(openButton.element);

  host.replaceChildren(topRow, actionRow);

  const render = (): void => {
    if (destroyed) return;
    host.setAttribute("aria-live", "polite");
    host.className = cn(
      "fixed top-4 right-4 z-50 pointer-events-auto block select-none",
      "w-80 max-w-[calc(100vw-2rem)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-3 shadow-[var(--sat-shadow-lg)]",
      "animate-in fade-in slide-in-from-top-2 duration-300",
      current.className,
    );
    headingEl.textContent = `${current.fileName} restored`;
  };

  render();

  return {
    update(next) {
      if (destroyed) return;
      current = { ...current, ...next };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      dismissButton.destroy();
      openButton.destroy();
      host.replaceChildren();
    },
  };
}
