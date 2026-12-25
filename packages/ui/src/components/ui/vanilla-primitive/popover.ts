/**
 * Vanilla DOM mount for the UI SDK popover primitive: trigger and lazy portal
 * content slots with Escape/outside dismissal, focus restoration, and full
 * agent-surface parity. All private renderer imports travel through
 * `renderer-adapter`.
 */
import type { PrimitiveInstance } from "@ui-sdk/core";
import {
  popover as popoverPrimitive,
  type PopoverFinalFocus,
  type PopoverInitialFocus,
  type PopoverOpenChangeReason,
} from "@ui-sdk/core/popover";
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

export interface VanillaPopoverOptions {
  readonly id?: string;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly modal?: boolean | "trap-focus";
  readonly dismissible?: boolean;
  readonly triggerEl?: HTMLElement;
  readonly triggerClassName?: string;
  readonly triggerAttributes?: VanillaAttributes;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly contentAttributes?: VanillaAttributes;
  readonly side?: VanillaMenuSide;
  readonly align?: VanillaMenuAlign;
  readonly sideOffset?: number;
  readonly alignOffset?: number;
  readonly collisionPadding?: number;
  readonly initialFocus?: PopoverInitialFocus;
  readonly finalFocus?: PopoverFinalFocus;
  readonly keepMounted?: boolean;
  readonly container?: HTMLElement;
  readonly onContentChange?: (content: HTMLDivElement | null) => void;
  readonly onOpenChange?: (
    open: boolean,
    details: { reason: PopoverOpenChangeReason; event?: Event },
  ) => void;
  readonly onOpenChangeComplete?: (open: boolean) => void;
}

export interface VanillaPopover {
  readonly instance: PrimitiveInstance;
  readonly trigger: HTMLElement;
  readonly content: HTMLDivElement | null;
  setOpen(open: boolean): void;
  update(next: Partial<VanillaPopoverOptions>): void;
  destroy(): void;
}

const DEFAULT_CONTENT_CLASS =
  "z-50 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-2 shadow-[var(--sat-shadow-lg)] outline-hidden";

function buildPopoverOptions(
  getCurrent: () => VanillaPopoverOptions,
  id: string,
) {
  const current = getCurrent();
  return {
    id,
    open: current.open,
    defaultOpen: current.defaultOpen,
    modal: current.modal ?? false,
    dismissible: current.dismissible,
    onOpenChange: (
      open: boolean,
      details: { reason: PopoverOpenChangeReason; event?: Event },
    ) => {
      getCurrent().onOpenChange?.(open, details);
    },
    onOpenChangeComplete: (open: boolean) => {
      getCurrent().onOpenChangeComplete?.(open);
    },
  };
}

export function mountVanillaPopover(
  options: VanillaPopoverOptions = {},
): VanillaPopover {
  let current: VanillaPopoverOptions = { ...options };
  const instance = popoverPrimitive(
    buildPopoverOptions(() => current, controlId("popover", current.id)),
  );
  const ownsTrigger = !current.triggerEl;
  const triggerEl = current.triggerEl ?? document.createElement("button");
  const triggerMounted: MountedSlot = mountSlot(
    instance,
    "trigger",
    {},
    triggerEl,
    () =>
      mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(
          current.triggerClassName
            ? { className: current.triggerClassName }
            : undefined,
          current.triggerAttributes,
        ),
      ),
  );

  let contentEl: HTMLDivElement | null = null;
  let contentMounted: MountedSlot | null = null;
  let lastContent: HTMLDivElement | null = null;

  const teardownContent = () => {
    contentMounted?.destroy();
    contentMounted = null;
    contentEl?.remove();
    contentEl = null;
  };

  const syncPresence = () => {
    const state = instance.get() as AnyState;
    const contentProps: Record<string, unknown> = {
      side: current.side ?? "bottom",
      align: current.align ?? "start",
      sideOffset: current.sideOffset ?? 4,
      alignOffset: current.alignOffset ?? 0,
      collisionPadding: current.collisionPadding ?? 12,
      initialFocus: current.initialFocus,
      finalFocus: current.finalFocus,
      keepMounted: current.keepMounted,
    };
    const contentPart = instance.part("content", contentProps);
    const shouldShow = present(contentPart, contentProps, state);

    if (shouldShow && !contentEl) {
      contentEl = document.createElement("div");
      (current.container ?? document.body).appendChild(contentEl);
      contentMounted = mountSlot(
        instance,
        "content",
        contentProps,
        contentEl,
        () =>
          mergeAttributes(
            { className: current.className ?? DEFAULT_CONTENT_CLASS },
            current.contentAttributes,
          ),
      );
    } else if (shouldShow && contentMounted) {
      contentMounted.sync();
    } else if (!shouldShow && contentEl) {
      teardownContent();
    }

    if (contentEl !== lastContent) {
      lastContent = contentEl;
      current.onContentChange?.(contentEl);
    }
  };

  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();

  return {
    instance,
    get trigger() {
      return triggerEl;
    },
    get content() {
      return contentEl;
    },
    setOpen(open: boolean) {
      current = { ...current, open };
      instance.setOptions(buildPopoverOptions(() => current, instance.id));
    },
    update(next) {
      current = { ...current, ...next };
      instance.setOptions(buildPopoverOptions(() => current, instance.id));
      triggerMounted.sync();
      syncPresence();
    },
    destroy() {
      unsubscribe();
      teardownContent();
      if (lastContent !== null) {
        lastContent = null;
        current.onContentChange?.(null);
      }
      triggerMounted.destroy();
      if (ownsTrigger) triggerEl.remove();
      instance.destroy();
    },
  };
}
