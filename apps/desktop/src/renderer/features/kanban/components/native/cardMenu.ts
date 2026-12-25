/**
 * Board-level lifted card action menu backed by `mountVanillaMenu`. It opens
 * one menu anchored at the hovered card trigger, closes before mutating, and
 * marks Delete with its approval sentence.
 */
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { annotateMenuItem } from "./dom";

export interface CardMenuTarget {
  readonly cardId: string;
  readonly laneIndex: number;
  readonly entryIndex: number;
  readonly anchor: HTMLElement;
  readonly cardTitle?: string;
}

export interface NativeCardMenuOptions {
  readonly onArchive: (laneIndex: number, entryIndex: number) => void;
  readonly onDelete: (laneIndex: number, entryIndex: number) => void;
  readonly onClose?: () => void;
  readonly container?: HTMLElement;
}

export interface NativeCardMenuHandle {
  open(target: CardMenuTarget): void;
  close(notify?: boolean): void;
  readonly isOpen: boolean;
  destroy(): void;
}

function deleteConfirmText(cardTitle?: string): string {
  return cardTitle
    ? `Deletes the card "${cardTitle}" permanently`
    : "Deletes this card permanently";
}

function buildItems(): VanillaMenuEntry[] {
  return [
    { value: "archive", label: "Archive" },
    { value: "delete", label: "Delete", destructive: true },
  ];
}

export function mountNativeCardMenu(
  options: NativeCardMenuOptions,
): NativeCardMenuHandle {
  let active: VanillaMenu | null = null;
  let target: CardMenuTarget | null = null;
  let destroyed = false;

  const finishAction = (value: string, actionTarget: CardMenuTarget) => {
    const menu = active;
    active = null;
    target = null;
    menu?.setOpen(false);
    if (menu) queueMicrotask(() => menu.destroy());
    if (destroyed) return;
    options.onClose?.();
    if (value === "archive") {
      options.onArchive(actionTarget.laneIndex, actionTarget.entryIndex);
    } else if (value === "delete") {
      options.onDelete(actionTarget.laneIndex, actionTarget.entryIndex);
    }
  };

  const dismiss = (menu: VanillaMenu, notify: boolean) => {
    if (active !== menu) return;
    active = null;
    target = null;
    queueMicrotask(() => menu.destroy());
    if (notify) options.onClose?.();
  };

  return {
    open(nextTarget) {
      if (destroyed) return;
      if (active) {
        const previous = active;
        active = null;
        previous.setOpen(false);
        previous.destroy();
      }
      target = nextTarget;
      const confirm = deleteConfirmText(nextTarget.cardTitle);
      let menu: VanillaMenu | null = null;
      menu = mountVanillaMenu({
        open: true,
        modal: "pointer",
        triggerEl: nextTarget.anchor,
        side: "bottom",
        align: "end",
        items: buildItems(),
        container: options.container,
        onAction: (value) => {
          if (value === "archive" || value === "delete") {
            finishAction(value, nextTarget);
          }
        },
        onOpenChange: (nextOpen) => {
          if (!nextOpen && menu) dismiss(menu, true);
        },
      });
      active = menu;
      annotateMenuItem(menu, "Delete", {
        "data-agent-confirm": confirm,
        "data-variant": "destructive",
      });
    },
    close(notify = false) {
      const menu = active;
      active = null;
      target = null;
      if (!menu) return;
      menu.setOpen(false);
      menu.destroy();
      if (notify) options.onClose?.();
    },
    get isOpen() {
      return active !== null && target !== null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      const menu = active;
      active = null;
      target = null;
      menu?.setOpen(false);
      menu?.destroy();
    },
  };
}
