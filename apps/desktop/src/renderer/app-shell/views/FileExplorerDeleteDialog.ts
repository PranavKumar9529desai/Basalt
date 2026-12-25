/**
 * Native alertdialog confirmation for deleting files/folders from the
 * File Explorer (ADR-0151). Uses `mountVanillaDialog` + `mountVanillaButton`.
 */
import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface DeleteConfirmDialogHandle {
  open(items: Array<{ path: string; name: string }>): void;
  destroy(): void;
}

export function mountDeleteConfirmDialog(
  onConfirm: (paths: string[]) => Promise<void>,
): DeleteConfirmDialogHandle {
  let pendingItems: Array<{ path: string; name: string }> = [];
  let dialog: VanillaDialog | null = null;
  let cancelBtn: VanillaControl<VanillaButtonOptions> | null = null;
  let confirmBtn: VanillaControl<VanillaButtonOptions> | null = null;
  let destroyed = false;

  const close = () => {
    pendingItems = [];
    confirmBtn?.destroy();
    confirmBtn = null;
    cancelBtn?.destroy();
    cancelBtn = null;
    dialog?.destroy();
    dialog = null;
  };

  return {
    open(items) {
      if (destroyed || items.length === 0) return;
      close();
      pendingItems = [...items];
      const displayName =
        items.length === 1 ? items[0]!.name : `${items.length} items`;

      const body = document.createElement("div");
      body.className = "flex flex-col gap-4 p-5";

      const title = document.createElement("h2");
      title.className =
        "sat-type-title font-medium text-[var(--sat-text-primary)]";
      title.textContent = `Delete "${displayName}"?`;

      const desc = document.createElement("p");
      desc.className = "sat-type-compact text-[var(--sat-text-muted)]";
      desc.textContent =
        items.length === 1
          ? "Move this item to the system trash?"
          : `Move ${items.length} items to the system trash?`;

      const actions = document.createElement("div");
      actions.className = "flex items-center justify-end gap-2";

      cancelBtn = mountVanillaButton({
        type: "button",
        ariaLabel: "Cancel",
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-transparent px-3 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer",
        onClick: () => close(),
      });
      cancelBtn.element.textContent = "Cancel";

      confirmBtn = mountVanillaButton({
        type: "button",
        ariaLabel: "Delete",
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-state-danger)] px-3 sat-type-compact font-medium text-[var(--sat-surface-1)] hover:opacity-90 cursor-pointer",
        onClick: () => {
          const paths = pendingItems.map((i) => i.path);
          close();
          void onConfirm(paths);
        },
      });
      confirmBtn.element.textContent = "Delete";

      actions.append(cancelBtn.element, confirmBtn.element);
      body.append(title, desc, actions);

      dialog = mountVanillaDialog({
        open: true,
        className:
          "fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] shadow-[var(--sat-shadow-lg)] outline-hidden",
        overlayClassName: "fixed inset-0 z-40 bg-black/40",
        contentAttributes: {
          role: "alertdialog",
          "aria-label": `Delete "${displayName}"?`,
        },
        onOpenChange: (open) => {
          if (!open) close();
        },
      });
      dialog.content[0]?.appendChild(body);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      close();
    },
  };
}
