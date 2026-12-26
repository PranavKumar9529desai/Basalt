/** Native quick-pick date preset popover for task date cell editors (ADR-0151). */
import {
  mountVanillaButton,
  mountVanillaPopover,
  type VanillaPopover,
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
  contains(target: Node | null): boolean;
  destroy(): void;
}

const PRESET_BUTTON_CLASS =
  "inline-flex h-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] focus-visible:outline-hidden";

export function mountDatePresetPopover(
  options: NativeDatePresetPopoverOptions,
): NativeDatePresetPopoverHandle {
  const disposables = new DisposableStore();
  let open = options.open;
  let contentStore = new DisposableStore();
  let popover: VanillaPopover | null = null;

  const anchor = document.createElement("span");
  anchor.className = "block w-full";
  anchor.appendChild(options.anchor);

  const containsTarget = (target: Node | null) =>
    Boolean(
      target &&
        (anchor.contains(target) || popover?.content?.contains(target)),
    );
  const closeOutside = (event: Event) => {
    if (!open) return;
    const target = event.target instanceof Node ? event.target : null;
    if (containsTarget(target)) return;
    open = false;
    popover?.setOpen(false);
    options.onOpenChange?.(false, "outside-press");
  };
  disposables.addEventListener(document, "click", closeOutside, true);
  disposables.addEventListener(document, "mousedown", closeOutside, true);

  popover = mountVanillaPopover({
    triggerEl: anchor,
    open,
    side: "top",
    align: "start",
    container: options.container,
    className:
      "z-50 flex items-center gap-1 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden",
    contentAttributes: {
      "aria-label": `Date presets for ${options.columnName}`,
      "data-bases-date-presets": "",
    },
    onOpenChange: (nextOpen, details) => {
      if (nextOpen === open) return;
      open = nextOpen;
      popover?.setOpen(nextOpen);
      options.onOpenChange?.(nextOpen, details.reason);
    },
    onContentChange: (content) => {
      contentStore.dispose();
      contentStore = new DisposableStore();
      if (!content) return;
      for (const preset of DATE_PRESETS) {
        if (preset.days === null) {
          const divider = document.createElement("span");
          divider.className =
            "mx-0.5 h-4 w-px shrink-0 bg-[var(--sat-layout-divider)]";
          divider.setAttribute("aria-hidden", "true");
          content.appendChild(divider);
        }
        const button = mountVanillaButton({
          type: "button",
          className: PRESET_BUTTON_CLASS,
          onClick: (event) => {
            event?.stopPropagation();
            options.onPick(preset.days);
          },
        });
        button.element.textContent = preset.label;
        contentStore.add(() => button.destroy());
        contentStore.addEventListener(button.element, "pointerdown", (event) =>
          event.preventDefault(),
        );
        content.appendChild(button.element);
      }
    },
  });

  return {
    element: anchor,
    setOpen(next) {
      if (open === next) return;
      open = next;
      popover?.setOpen(next);
    },
    contains(target) {
      return containsTarget(target);
    },
    destroy() {
      contentStore.dispose();
      popover?.destroy();
      disposables.dispose();
      anchor.remove();
    },
  };
}
