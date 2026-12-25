/**
 * Native imperative DOM window caption controls (Minimize, Maximize / Restore,
 * Close) built over `mountVanillaButton` and pure `@workspace/icons` SVG
 * glyphs (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton, type VanillaButtonOptions, type VanillaControl } from "../ui/vanilla-primitive";
import { cn } from "../../lib/utils";

export interface MountWindowControlsOptions {
  readonly isMaximized?: boolean;
  readonly className?: string;
  readonly onMinimize?: () => void;
  readonly onMaximize?: () => void;
  readonly onClose?: () => void;
}

export interface WindowControlsHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<MountWindowControlsOptions>): void;
  destroy(): void;
}

const CAPTION_BUTTON_CLASS =
  "flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-surface-3)]/80";

const CLOSE_BUTTON_CLASS =
  "flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-state-danger)] hover:text-[var(--sat-text-inverse)] active:bg-[var(--sat-state-danger)] active:text-[var(--sat-text-inverse)]";

const NO_DRAG_STYLE = "-webkit-app-region: no-drag";

function renderIcon(
  el: HTMLElement,
  name: "minus" | "square" | "copy" | "x",
): void {
  const svg = createIconSvg(name, { size: 12 });
  if (!svg) {
    el.replaceChildren();
    return;
  }
  svg.setAttribute("aria-hidden", "true");
  el.replaceChildren(svg);
}

/**
 * Create and return imperative window caption controls. Callers append
 * `handle.element` into the caption slot and call `handle.destroy()` on
 * teardown.
 */
export function mountWindowControls(
  options: MountWindowControlsOptions = {},
): WindowControlsHandle {
  let current: MountWindowControlsOptions = { ...options };
  let lastMaximized = Boolean(current.isMaximized);

  const element = document.createElement("div");
  element.setAttribute("aria-label", "Window management");
  element.className = cn("flex h-full items-center select-none", current.className);

  const minimizeBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Minimize",
    className: CAPTION_BUTTON_CLASS,
    attributes: {
      tabindex: -1,
      "data-app-region": "no-drag",
      style: NO_DRAG_STYLE,
    },
    onClick: () => current.onMinimize?.(),
  });
  renderIcon(minimizeBtn.element, "minus");

  const maximizeBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: lastMaximized ? "Restore" : "Maximize",
    className: CAPTION_BUTTON_CLASS,
    attributes: {
      tabindex: -1,
      "data-app-region": "no-drag",
      style: NO_DRAG_STYLE,
    },
    onClick: () => current.onMaximize?.(),
  });
  renderIcon(maximizeBtn.element, lastMaximized ? "copy" : "square");

  const closeBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    ariaLabel: "Close",
    className: CLOSE_BUTTON_CLASS,
    attributes: {
      tabindex: -1,
      "data-app-region": "no-drag",
      style: NO_DRAG_STYLE,
    },
    onClick: () => current.onClose?.(),
  });
  renderIcon(closeBtn.element, "x");

  element.append(minimizeBtn.element, maximizeBtn.element, closeBtn.element);

  return {
    element,
    update(next) {
      current = { ...current, ...next };
      if (next.className !== undefined) {
        element.className = cn("flex h-full items-center select-none", current.className);
      }
      const nextMaximized = Boolean(current.isMaximized);
      if (nextMaximized !== lastMaximized) {
        lastMaximized = nextMaximized;
        maximizeBtn.update({ ariaLabel: nextMaximized ? "Restore" : "Maximize" });
        renderIcon(maximizeBtn.element, nextMaximized ? "copy" : "square");
      }
    },
    destroy() {
      minimizeBtn.destroy();
      maximizeBtn.destroy();
      closeBtn.destroy();
      element.remove();
    },
  };
}
