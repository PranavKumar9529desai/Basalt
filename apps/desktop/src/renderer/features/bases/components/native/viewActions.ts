/**
 * Native Vanilla menu for view-level actions (duplicate/delete) with
 * destructive confirmation metadata parity (ADR-0151).
 */
import { mountVanillaMenu } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface NativeViewActionsMenuOptions {
  readonly viewName: string;
  readonly deleteDisabled: boolean;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly container?: HTMLElement;
}

export interface NativeViewActionsMenuHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  destroy(): void;
}

export function mountViewActionsMenu(
  options: NativeViewActionsMenuOptions,
): NativeViewActionsMenuHandle {
  const disposables = new DisposableStore();
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.setAttribute("aria-label", "View actions");
  trigger.className =
    "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  trigger.textContent = "⋮";

  const menu = mountVanillaMenu({
    ariaLabel: "View actions",
    triggerEl: trigger,
    align: "end",
    container: options.container,
    items: [
      { value: "duplicate", label: "Duplicate view" },
      {
        value: "delete",
        label: "Delete view",
        destructive: true,
        disabled: options.deleteDisabled,
      },
    ],
    onAction: (value) => {
      if (value === "duplicate") options.onDuplicate();
      else if (value === "delete") options.onDelete();
    },
  });

  const decorate = () => {
    const content = menu.content;
    if (!content) return;
    const deleteItem = Array.from(
      content.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === "Delete view");
    if (!deleteItem) return;
    deleteItem.setAttribute(
      "data-agent-confirm",
      `Deletes the "${options.viewName}" view`,
    );
    deleteItem.setAttribute("data-variant", "destructive");
  };
  disposables.addEventListener(trigger, "click", () => {
    decorate();
    queueMicrotask(decorate);
  });

  disposables.add(() => {
    menu.destroy();
    trigger.remove();
  });

  return {
    element: trigger,
    disposables,
    destroy() {
      disposables.dispose();
    },
  };
}
