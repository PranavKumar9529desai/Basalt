import { createIconSvg } from "@workspace/icons";
import { cn } from "../../lib/utils";
import {
  mountVanillaButton,
  mountVanillaProgress,
  type VanillaButtonOptions,
  type VanillaControl,
} from "../ui/vanilla-primitive";

export interface IndexingToastOptions {
  total: number;
  indexed: number;
  percentage: number;
  isComplete: boolean;
  onDismiss?: () => void;
  className?: string;
}

export interface IndexingToastHandle {
  update(next: Partial<IndexingToastOptions>): void;
  destroy(): void;
}

/**
 * Native indexing progress toast (ADR-0151): host-as-`<output>` DOM mount
 * with progress bar, count meta, and optional dismiss button.
 */
export function mountIndexingToast(
  host: HTMLElement,
  initial: IndexingToastOptions,
): IndexingToastHandle {
  let current: IndexingToastOptions = { ...initial };
  let destroyed = false;

  const topRow = document.createElement("div");
  topRow.className = "flex items-start justify-between gap-2";
  const textCol = document.createElement("div");
  textCol.className = "flex flex-col";
  const titleEl = document.createElement("span");
  titleEl.className =
    "sat-type-compact font-semibold text-[var(--sat-text-primary)]";
  const subtitleEl = document.createElement("span");
  subtitleEl.className =
    "mt-0.5 sat-type-label text-[var(--sat-text-muted)] leading-tight";
  textCol.append(titleEl, subtitleEl);

  const dismissButton: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Dismiss",
    className:
      "inline-flex size-6 items-center justify-center rounded-[min(var(--radius-md),10px)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => current.onDismiss?.(),
  });
  const closeIcon = createIconSvg("x", { size: 14, stroke: 2 });
  if (closeIcon) dismissButton.element.appendChild(closeIcon);
  topRow.append(textCol, dismissButton.element);

  const progress = mountVanillaProgress({
    ariaLabel: "Vault indexing",
    value: 0,
    min: 0,
    max: 100,
    className: "mt-2.5 flex flex-col gap-1",
  });

  const metaRow = document.createElement("div");
  metaRow.className =
    "mt-1.5 flex items-center justify-between sat-type-micro text-[var(--sat-text-muted)] font-mono";
  const countEl = document.createElement("span");
  const pctEl = document.createElement("span");
  metaRow.append(countEl, pctEl);

  host.replaceChildren(topRow, progress.element, metaRow);

  const render = (): void => {
    if (destroyed) return;
    host.setAttribute("aria-live", "polite");
    host.className = cn(
      "fixed top-4 right-4 z-50 pointer-events-auto block",
      "w-80 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-3.5 shadow-[var(--sat-shadow-lg)] select-none",
      "animate-in fade-in slide-in-from-top-2 duration-300",
      current.className,
    );
    const displayPercentage = current.isComplete
      ? 100
      : Math.min(100, Math.max(0, current.percentage));
    titleEl.textContent = current.isComplete
      ? "Indexing complete"
      : "Indexing vault…";
    subtitleEl.textContent = current.isComplete
      ? "All notes and tags are fully indexed."
      : "Some functionality may not be available until this is complete.";
    countEl.textContent = `${current.indexed.toLocaleString()} / ${current.total.toLocaleString()} notes`;
    pctEl.textContent = `${Math.round(displayPercentage)}%`;
    progress.update({ value: displayPercentage });
    if (current.onDismiss) {
      if (dismissButton.element.parentElement !== topRow) {
        topRow.appendChild(dismissButton.element);
      }
    } else {
      dismissButton.element.remove();
    }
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
      progress.destroy();
      host.replaceChildren();
    },
  };
}
