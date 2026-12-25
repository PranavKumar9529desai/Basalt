/** Native quick-pick date preset popover for task date cell editors (ADR-0151). */
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { DATE_PRESETS } from "../../lib/datePresets";

export interface NativeDatePresetPopoverOptions {
  readonly open: boolean;
  readonly onOpenChange?: (open: boolean, reason?: string) => void;
  readonly columnName: string;
  readonly onPick: (days: number | null) => void;
  readonly container?: HTMLElement;
  readonly anchor: HTMLElement;
}

export interface NativeDatePresetPopoverHandle {
  readonly element: HTMLElement;
  setOpen(open: boolean): void;
  destroy(): void;
}

export function mountDatePresetPopover(
  options: NativeDatePresetPopoverOptions,
): NativeDatePresetPopoverHandle {
  const disposables = new DisposableStore();
  let buttons: Array<{ destroy(): void }> = [];

  const anchor = document.createElement("span");
  anchor.className = "block w-full";
  anchor.appendChild(options.anchor);

  const popover = mountVanillaPopover({
    triggerEl: anchor,
    open: options.open,
    side: "top",
    align: "start",
    container: options.container,
    className:
      "z-50 flex items-center gap-1 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2.5 shadow-[var(--sat-shadow-lg)] outline-hidden",
    contentAttributes: {
      "aria-label": `Date presets for ${options.columnName}`,
      "data-bases-date-presets": "",
    },
    onOpenChange: (open, details) => {
      options.onOpenChange?.(open, details.reason);
    },
    onContentChange: (content) => {
      for (const button of buttons) button.destroy();
      buttons = [];
      if (!content) return;
      for (const preset of DATE_PRESETS) {
        const button = mountVanillaButton({
          type: "button",
          className: "sat-type-compact",
          onClick: (event) => {
            event?.stopPropagation();
            options.onPick(preset.days);
          },
        });
        button.element.textContent = preset.label;
        disposables.addEventListener(button.element, "pointerdown", (event) =>
          event.preventDefault(),
        );
        buttons.push(button);
        content.appendChild(button.element);
      }
    },
  });

  return {
    element: anchor,
    setOpen(open) {
      popover.setOpen(open);
    },
    destroy() {
      for (const button of buttons) button.destroy();
      buttons = [];
      popover.destroy();
      disposables.dispose();
      anchor.remove();
    },
  };
}
