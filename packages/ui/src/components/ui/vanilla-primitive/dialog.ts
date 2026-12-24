/**
 * Vanilla DOM mount for the UI SDK dialog primitive: presence, content/backdrop
 * parts and open-state updates without React. All private renderer imports
 * travel through `renderer-adapter`.
 */
import { dialog as dialogPrimitive } from "@ui-sdk/core/dialog";
import type { PrimitiveInstance } from "@ui-sdk/core";
import { present } from "./renderer-adapter";
import {
  controlId,
  mergeAttributes,
  mountSlot,
  type AnyState,
  type MountedSlot,
  type VanillaAttributes,
} from "./shared";

export interface VanillaDialogOptions {
  id?: string;
  open?: boolean;
  modal?: boolean | "trap-focus";
  className?: string;
  overlayClassName?: string;
  contentAttributes?: VanillaAttributes;
  overlayAttributes?: VanillaAttributes;
  initialFocus?: string;
  finalFocus?: string;
  keepMounted?: boolean;
  container?: HTMLElement;
  onContentChange?: (
    content: HTMLDivElement | null,
    backdrop: HTMLDivElement | null,
  ) => void;
  onOpenChange?: (open: boolean, details: unknown) => void;
  onOpenChangeComplete?: (open: boolean) => void;
}

export interface VanillaDialog {
  readonly instance: PrimitiveInstance;
  readonly content: HTMLDivElement[];
  readonly backdrop: HTMLDivElement[];
  setOpen(open: boolean): void;
  update(next: Partial<VanillaDialogOptions>): void;
  destroy(): void;
}

function dialogOptions(
  getCurrent: () => VanillaDialogOptions,
  id: string,
) {
  const initial = getCurrent();
  return {
    id,
    open: initial.open,
    modal: initial.modal ?? true,
    onOpenChange: (open: boolean, details: unknown) => {
      getCurrent().onOpenChange?.(open, details);
    },
    onOpenChangeComplete: (open: boolean) => {
      getCurrent().onOpenChangeComplete?.(open);
    },
  };
}

export function mountVanillaDialog(
  options: VanillaDialogOptions = {},
): VanillaDialog {
  let current: VanillaDialogOptions = { ...options };
  const instance = dialogPrimitive(
    dialogOptions(() => current, controlId("dialog", current.id)),
  );
  let backdropEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  let backdropMounted: MountedSlot | null = null;
  let contentMounted: MountedSlot | null = null;
  let lastContent: HTMLDivElement | null = null;
  let lastBackdrop: HTMLDivElement | null = null;

  const teardownContent = () => {
    contentMounted?.destroy();
    contentMounted = null;
    contentEl?.remove();
    contentEl = null;
  };
  const teardownBackdrop = () => {
    backdropMounted?.destroy();
    backdropMounted = null;
    backdropEl?.remove();
    backdropEl = null;
  };

  const syncPresence = () => {
    const state = instance.get() as AnyState;
    const backdropPart = instance.part("backdrop", {});
    const showBackdrop = present(backdropPart, {}, state);
    const contentProps = {
      initialFocus: current.initialFocus,
      finalFocus: current.finalFocus,
      keepMounted: current.keepMounted,
    };
    const contentPart = instance.part("content", contentProps);
    const showContent = present(contentPart, contentProps, state);

    if (showBackdrop && !backdropEl) {
      backdropEl = document.createElement("div");
      (current.container ?? document.body).appendChild(backdropEl);
      backdropMounted = mountSlot(
        instance,
        "backdrop",
        {},
        backdropEl,
        () =>
          mergeAttributes(
            current.overlayClassName
              ? { className: current.overlayClassName }
              : undefined,
            current.overlayAttributes,
          ),
      );
    } else if (showBackdrop && backdropMounted) {
      backdropMounted.sync();
    } else if (!showBackdrop && backdropEl) {
      teardownBackdrop();
    }

    if (showContent && !contentEl) {
      contentEl = document.createElement("div");
      (current.container ?? document.body).appendChild(contentEl);
      contentMounted = mountSlot(
        instance,
        "content",
        contentProps,
        contentEl,
        () =>
          mergeAttributes(
            current.className ? { className: current.className } : undefined,
            current.contentAttributes,
          ),
      );
    } else if (showContent && contentMounted) {
      contentMounted.sync();
    } else if (!showContent && contentEl) {
      teardownContent();
    }

    if (contentEl !== lastContent || backdropEl !== lastBackdrop) {
      lastContent = contentEl;
      lastBackdrop = backdropEl;
      current.onContentChange?.(contentEl, backdropEl);
    }
  };

  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();
  return {
    instance,
    get content() {
      return contentEl ? [contentEl] : [];
    },
    get backdrop() {
      return backdropEl ? [backdropEl] : [];
    },
    setOpen(open: boolean) {
      current = { ...current, open };
      instance.setOptions(dialogOptions(() => current, instance.id));
    },
    update(next) {
      current = { ...current, ...next };
      instance.setOptions(dialogOptions(() => current, instance.id));
      syncPresence();
    },
    destroy() {
      unsubscribe();
      teardownBackdrop();
      teardownContent();
      if (lastContent !== null || lastBackdrop !== null) {
        lastContent = null;
        lastBackdrop = null;
        current.onContentChange?.(null, null);
      }
      instance.destroy();
    },
  };
}
