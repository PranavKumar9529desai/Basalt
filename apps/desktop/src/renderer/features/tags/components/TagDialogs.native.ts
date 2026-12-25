/**
 * Native merge/rename/delete confirmations for the Tags pane (ADR-0151).
 * Uses `mountVanillaDialog` + `mountVanillaButton`; each slot reconciles by
 * payload key, keeping an open dialog intact across unrelated pane updates.
 */
import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaControl,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface TagClashState {
  readonly source: string;
  readonly target: string;
}

export interface TagRenamePlanViewState {
  readonly source: string;
  readonly target: string;
  readonly notes: number;
  readonly subtags: number;
}

export interface TagDialogsState {
  readonly clash: TagClashState | null;
  readonly renamePlan: TagRenamePlanViewState | null;
  readonly deletingTag: string | null;
}

export interface TagDialogsCallbacks {
  onClashDismiss(): void;
  onMerge(): void;
  onRenameDismiss(): void;
  onRenameConfirm(): void;
  onDeleteDismiss(): void;
  onDeleteConfirm(): void;
}

export interface TagDialogsHandle {
  sync(state: TagDialogsState): void;
  destroy(): void;
}

interface DialogSpec {
  readonly key: string;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly confirmText?: string;
  readonly destructive?: boolean;
  readonly onDismiss: () => void;
  readonly onConfirm: () => void;
}

interface DialogSlot {
  readonly sync: (spec: DialogSpec | null) => void;
  readonly close: () => void;
}

function createDialogSlot(): DialogSlot {
  let key: string | null = null;
  let dialog: VanillaDialog | null = null;
  let cancelButton: VanillaControl<unknown> | null = null;
  let confirmButton: VanillaControl<unknown> | null = null;

  const close = (): void => {
    key = null;
    cancelButton?.destroy();
    confirmButton?.destroy();
    cancelButton = null;
    confirmButton = null;
    dialog?.destroy();
    dialog = null;
  };

  const open = (spec: DialogSpec): void => {
    const body = document.createElement("div");
    body.className = "flex flex-col gap-4 p-5";

    const title = document.createElement("h2");
    title.className =
      "sat-type-title font-medium text-[var(--sat-text-primary)]";
    title.textContent = spec.title;

    const desc = document.createElement("p");
    desc.className = "sat-type-compact text-[var(--sat-text-muted)]";
    desc.textContent = spec.description;

    const actions = document.createElement("div");
    actions.className = "flex items-center justify-end gap-2";

    const cancel = mountVanillaButton({
      type: "button",
      className:
        "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-transparent px-3 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer",
      onClick: () => {
        close();
        spec.onDismiss();
      },
    });
    cancel.element.textContent = "Cancel";

    const confirm = mountVanillaButton({
      type: "button",
      attributes: spec.confirmText
        ? { "data-agent-confirm": spec.confirmText }
        : undefined,
      className: spec.destructive
        ? "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-state-danger)] px-3 sat-type-compact font-medium text-[var(--sat-surface-1)] hover:opacity-90 cursor-pointer"
        : "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 sat-type-compact font-medium text-[var(--sat-text-on-accent)] hover:brightness-110 cursor-pointer",
      onClick: () => {
        void Promise.resolve(spec.onConfirm()).catch(() => {});
      },
    });
    confirm.element.textContent = spec.confirmLabel;

    actions.append(cancel.element, confirm.element);
    body.append(title, desc, actions);

    cancelButton = cancel as VanillaControl<unknown>;
    confirmButton = confirm as VanillaControl<unknown>;
    dialog = mountVanillaDialog({
      open: true,
      className:
        "fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] shadow-[var(--sat-shadow-lg)] outline-hidden",
      overlayClassName: "fixed inset-0 z-40 bg-black/40",
      contentAttributes: {
        role: "alertdialog",
        "aria-label": spec.title,
      },
      onOpenChange: (open) => {
        if (open) return;
        close();
        spec.onDismiss();
      },
    });
    dialog.content[0]?.appendChild(body);
  };

  return {
    sync(spec) {
      const nextKey = spec?.key ?? null;
      if (nextKey === key) return;
      close();
      if (!spec) return;
      key = spec.key;
      open(spec);
    },
    close() {
      close();
    },
  };
}

export function mountTagDialogs(callbacks: TagDialogsCallbacks): TagDialogsHandle {
  const clashSlot = createDialogSlot();
  const renameSlot = createDialogSlot();
  const deleteSlot = createDialogSlot();
  let destroyed = false;

  return {
    sync(state) {
      if (destroyed) return;
      clashSlot.sync(
        state.clash
          ? {
              key: `${state.clash.source}->${state.clash.target}`,
              title: "Merge tags",
              description: `Tag #${state.clash.target} already exists. Renaming #${state.clash.source} to #${state.clash.target} will merge all notes carrying both tags. Do you want to continue?`,
              confirmLabel: "Merge",
              confirmText: `Merges #${state.clash.source} into #${state.clash.target}`,
              onDismiss: callbacks.onClashDismiss,
              onConfirm: callbacks.onMerge,
            }
          : null,
      );
      renameSlot.sync(
        state.renamePlan
          ? {
              key: `${state.renamePlan.source}->${state.renamePlan.target}:${state.renamePlan.notes}:${state.renamePlan.subtags}`,
              title: "Rename tag",
              description: `Rename #${state.renamePlan.source} to #${state.renamePlan.target}? ${
                state.renamePlan.notes
              } note${state.renamePlan.notes === 1 ? "" : "s"} will be rewritten${
                state.renamePlan.subtags > 0
                  ? `, including ${state.renamePlan.subtags} subtag${
                      state.renamePlan.subtags === 1 ? "" : "s"
                    }`
                  : ""
              }. The previous text stays available through Undo.`,
              confirmLabel: "Rename",
              confirmText: `Rewrites every note carrying #${state.renamePlan.source} to #${state.renamePlan.target}`,
              onDismiss: callbacks.onRenameDismiss,
              onConfirm: callbacks.onRenameConfirm,
            }
          : null,
      );
      deleteSlot.sync(
        state.deletingTag
          ? {
              key: state.deletingTag,
              title: `Delete #${state.deletingTag}?`,
              description: `Are you sure you want to delete #${state.deletingTag}? It will be removed from all notes across the vault.`,
              confirmLabel: "Delete",
              confirmText: `Are you sure you want to delete #${state.deletingTag}? It will be removed from all notes across the vault.`,
              destructive: true,
              onDismiss: callbacks.onDeleteDismiss,
              onConfirm: callbacks.onDeleteConfirm,
            }
          : null,
      );
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clashSlot.close();
      renameSlot.close();
      deleteSlot.close();
    },
  };
}
