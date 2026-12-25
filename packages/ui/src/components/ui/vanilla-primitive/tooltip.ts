/**
 * Vanilla DOM mount for the UI SDK tooltip primitive: attaches to a caller-
 * owned trigger element and portals tooltip content lazily while open without
 * resorting to native `title=` tooltips.
 * All private renderer imports travel through `renderer-adapter`.
 */
import type { PrimitiveInstance } from "@ui-sdk/core";
import { tooltip as tooltipPrimitive } from "@ui-sdk/core/tooltip";
import { present } from "./renderer-adapter";
import {
  controlId,
  mergeAttributes,
  mountSlot,
  type AnyState,
  type MountedSlot,
  type VanillaAttributes,
} from "./shared";
import type { VanillaMenuAlign, VanillaMenuSide } from "./menu";

export interface VanillaTooltipOptions {
  readonly id?: string;
  readonly triggerEl: HTMLElement;
  readonly text: string;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly disabled?: boolean;
  readonly delay?: number;
  readonly closeDelay?: number;
  readonly type?: "label" | "description";
  readonly shortcut?: string;
  readonly side?: VanillaMenuSide;
  readonly align?: VanillaMenuAlign;
  readonly sideOffset?: number;
  readonly alignOffset?: number;
  readonly collisionPadding?: number;
  readonly className?: string;
  readonly contentAttributes?: VanillaAttributes;
  readonly container?: HTMLElement;
  readonly onOpenChange?: (open: boolean, details: unknown) => void;
}

export interface VanillaTooltip {
  readonly instance: PrimitiveInstance;
  readonly content: HTMLDivElement | null;
  update(next: Partial<Omit<VanillaTooltipOptions, "triggerEl">>): void;
  destroy(): void;
}

const DEFAULT_TOOLTIP_CLASS =
  "z-50 w-fit max-w-[300px] rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-2.5 py-1.5 sat-type-compact leading-normal text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)] pointer-events-none select-none";

function buildTooltipOptions(
  getCurrent: () => VanillaTooltipOptions,
  id: string,
) {
  const current = getCurrent();
  return {
    id,
    open: current.open,
    defaultOpen: current.defaultOpen,
    disabled: current.disabled,
    delay: current.delay ?? 400,
    closeDelay: current.closeDelay ?? 0,
    type: current.type,
    shortcut: current.shortcut,
    onOpenChange: (open: boolean, details: unknown) => {
      getCurrent().onOpenChange?.(open, details);
    },
  };
}

export function mountVanillaTooltip(
  options: VanillaTooltipOptions,
): VanillaTooltip {
  let current: VanillaTooltipOptions = { ...options };
  const instance = tooltipPrimitive(
    buildTooltipOptions(() => current, controlId("tooltip", current.id)),
  );
  // Preserve data-slot on controls that already wrap a vanilla primitive
  // without freezing mutable attributes such as aria-label.
  const preservedSlot = current.triggerEl.getAttribute("data-slot");
  const triggerMounted: MountedSlot = mountSlot(
    instance,
    "trigger",
    {},
    current.triggerEl,
    () => (preservedSlot ? { "data-slot": preservedSlot } : undefined),
  );

  let contentEl: HTMLDivElement | null = null;
  let contentMounted: MountedSlot | null = null;

  const teardownContent = () => {
    contentMounted?.destroy();
    contentMounted = null;
    contentEl?.remove();
    contentEl = null;
  };

  const syncPresence = () => {
    const state = instance.get() as AnyState;
    const contentProps: Record<string, unknown> = {
      side: current.side ?? "top",
      align: current.align ?? "center",
      sideOffset: current.sideOffset ?? 4,
      alignOffset: current.alignOffset ?? 0,
      collisionPadding: current.collisionPadding ?? 12,
    };
    const contentPart = instance.part("content", contentProps);
    const shouldShow = present(contentPart, contentProps, state) && Boolean(current.text);

    if (shouldShow && !contentEl) {
      contentEl = document.createElement("div");
      contentEl.textContent = current.text;
      (current.container ?? document.body).appendChild(contentEl);
      contentMounted = mountSlot(
        instance,
        "content",
        contentProps,
        contentEl,
        () =>
          mergeAttributes(
            { className: current.className ?? DEFAULT_TOOLTIP_CLASS },
            current.contentAttributes,
          ),
      );
    } else if (shouldShow && contentMounted && contentEl) {
      if (contentEl.textContent !== current.text) {
        contentEl.textContent = current.text;
      }
      contentMounted.sync();
    } else if (!shouldShow && contentEl) {
      teardownContent();
    }
  };

  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();

  return {
    instance,
    get content() {
      return contentEl;
    },
    update(next) {
      current = { ...current, ...next };
      instance.setOptions(buildTooltipOptions(() => current, instance.id));
      triggerMounted.sync();
      syncPresence();
    },
    destroy() {
      unsubscribe();
      teardownContent();
      triggerMounted.destroy();
      instance.destroy();
    },
  };
}
