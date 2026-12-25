import { createIconSvg } from "@workspace/icons";
import { createClipboard, type EndpointTables } from "@workspace/platform";
import { label } from "@workspace/ui";
import {
  mountConfirmDialog,
  type ConfirmDialogHandle,
} from "@workspace/ui/components/confirm-dialog";
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaSwitch,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaSwitch,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { createFileRecoveryController } from "../hooks/useFileRecoveryController.native";
import {
  recoveryFileBadge,
  olderVersion,
} from "../lib/recovery";
import { mountFileRecoveryColumn, type FileRecoveryColumnHandle } from "./FileRecoveryColumn.native";
import { mountFileRecoveryPreview, type FileRecoveryPreviewHandle } from "./FileRecoveryPreview.native";

export interface FileRecoveryModalOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
  getEndpoints: () => EndpointTables;
}

export interface FileRecoveryModalHandle {
  update(next: Partial<FileRecoveryModalOptions>): void;
  destroy(): void;
}

const CONTENT_CLASS = cn(
  DIALOG_CONTENT_CLASS,
  "grid h-[min(720px,86vh)] w-[min(1040px,94vw)] max-w-none grid-cols-[minmax(240px,300px)_minmax(0,1fr)] gap-0 overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-lg)] sm:max-w-none",
);

const OUTLINE_SM_CLASS =
  "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent px-2.5 sat-type-body text-[var(--sat-text-primary)] outline-hidden hover:bg-[var(--sat-wash-hover)] disabled:pointer-events-none disabled:opacity-50";

const GHOST_ICON_CLASS =
  "inline-flex size-7 cursor-pointer items-center justify-center rounded-[min(var(--radius-md),12px)] border-0 bg-transparent p-0 text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50";

/**
 * Native file recovery modal (ADR-0151): vault search + version timeline on
 * the left, version reader with diff/copy/restore on the right, and the
 * nested native ConfirmDialog for restore confirmation.
 */
export function mountFileRecoveryModal(
  initial: FileRecoveryModalOptions,
): FileRecoveryModalHandle {
  let options: FileRecoveryModalOptions = { ...initial };
  let destroyed = false;
  let internalOpen = false;
  let internalInitialPath: string | null | undefined = undefined;
  let confirmRestore = false;
  let copied = false;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  const controller = createFileRecoveryController({
    getEndpoints: () => options.getEndpoints(),
  });

  interface ContentRefs {
    nameEl: HTMLSpanElement;
    badgeEl: HTMLSpanElement;
    showSwitch: VanillaSwitch;
    copyButton: VanillaControl<VanillaButtonOptions>;
    restoreButton: VanillaControl<VanillaButtonOptions>;
    closeButton: VanillaControl<VanillaButtonOptions>;
    restoreErrorEl: HTMLOutputElement;
    column: FileRecoveryColumnHandle;
    previewHost: HTMLDivElement;
    preview: FileRecoveryPreviewHandle;
  }
  let refs: ContentRefs | null = null;

  let confirmDialog!: ConfirmDialogHandle;
  let dialog!: VanillaDialog;

  const selectedName = (): string => {
    const path = controller.getState().selectedPath;
    return path ? label(path) : "";
  };

  const clearCopyTimer = (): void => {
    if (copyTimer !== null) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
  };

  const render = (): void => {
    if (destroyed) return;
    const state = controller.getState();
    const name = selectedName();
    if (refs) {
      refs.nameEl.textContent = name;
      const badge = state.selectedPath
        ? recoveryFileBadge(state.selectedPath)
        : null;
      if (badge) {
        refs.badgeEl.textContent = badge;
        refs.badgeEl.hidden = false;
      } else {
        refs.badgeEl.textContent = "";
        refs.badgeEl.hidden = true;
      }
      refs.showSwitch.update({ checked: state.showDiff });
      refs.copyButton.update({
        disabled: state.preview.status !== "ready",
      });
      refs.copyButton.element.textContent = copied ? "Copied" : "Copy";
      const restoreDisabled =
        (state.preview.status !== "ready" && state.preview.status !== "empty") ||
        state.isRestoring ||
        !state.selectedTimestamp;
      refs.restoreButton.update({ disabled: restoreDisabled });
      refs.restoreButton.element.textContent = state.isRestoring
        ? "Restoring…"
        : "Restore";
      if (state.restoreError) {
        refs.restoreErrorEl.textContent = state.restoreError;
        refs.restoreErrorEl.hidden = false;
      } else {
        refs.restoreErrorEl.textContent = "";
        refs.restoreErrorEl.hidden = true;
      }
      refs.column.update({
        files: state.files,
        filesStatus: state.filesStatus,
        filesError: state.filesError,
        query: state.query,
        selectedPath: state.selectedPath,
        versions: state.versions,
        versionsStatus: state.versionsStatus,
        selectedTimestamp: state.selectedTimestamp,
      });
      refs.preview.update({
        preview: state.preview,
        showDiff: state.showDiff,
        diff: state.diff,
        diffFrom:
          olderVersion(state.versions, state.selectedTimestamp)?.timestamp ??
          null,
        diffTo: state.selectedTimestamp,
      });
    }

    const selectedVersion =
      state.versions.find(
        (version) => version.timestamp === state.selectedTimestamp,
      ) ?? null;
    const deleted = selectedVersion?.reason === "deleted";
    confirmDialog.update({
      open: confirmRestore,
      title: "Restore this version?",
      description: deleted
        ? `Recreates “${name}”.`
        : `Replaces “${name}” with this version.`,
      confirmLabel: "Restore",
      confirmText: deleted
        ? `Recreates "${name}"`
        : `Replaces "${name}" with this earlier version`,
      onOpenChange: (next) => {
        if (next) return;
        confirmRestore = false;
        render();
      },
      onConfirm: async () => {
        const path = controller.getState().selectedPath;
        const ok = await controller.restoreSelected();
        if (!ok) throw new Error("Restore failed");
        confirmRestore = false;
        options.onRestored?.(path);
        closeModal();
      },
    });
  };

  const closeModal = (): void => {
    internalOpen = false;
    confirmRestore = false;
    clearCopyTimer();
    copied = false;
    controller.setOpen(false, options.initialPath);
    dialog.setOpen(false);
    render();
    options.onOpenChange?.(false);
  };

  const handleCopy = async (): Promise<void> => {
    const state = controller.getState();
    if (state.preview.status !== "ready") return;
    try {
      await createClipboard(options.getEndpoints()).writeText(
        state.preview.content,
      );
      copied = true;
      clearCopyTimer();
      copyTimer = setTimeout(() => {
        copyTimer = null;
        copied = false;
        render();
      }, 1500);
      render();
    } catch {
      copied = false;
      render();
    }
  };

  const teardownContent = (): void => {
    if (!refs) return;
    const current = refs;
    refs = null;
    current.column.destroy();
    current.preview.destroy();
    current.showSwitch.destroy();
    current.copyButton.destroy();
    current.restoreButton.destroy();
    current.closeButton.destroy();
    current.restoreErrorEl.remove();
  };

  const buildContent = (content: HTMLDivElement): void => {
    teardownContent();
    content.replaceChildren();

    const column = mountFileRecoveryColumn(content, {
      files: [],
      filesStatus: "idle",
      filesError: null,
      query: "",
      onQueryChange: (value) => controller.setQuery(value),
      selectedPath: "",
      onSelectPath: (path) => controller.setSelectedPath(path),
      versions: [],
      versionsStatus: "idle",
      selectedTimestamp: null,
      onSelectVersion: (timestamp) => controller.selectVersion(timestamp),
      onRetryFiles: () => controller.retryFiles(),
    });

    const section = document.createElement("section");
    section.className = "flex min-h-0 min-w-0 flex-col";
    content.appendChild(section);

    const header = document.createElement("div");
    header.className =
      "flex h-11 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] pr-2 pl-3";

    const titleWrap = document.createElement("div");
    titleWrap.className = "flex min-w-0 flex-1 items-center gap-2";
    const nameEl = document.createElement("span");
    nameEl.className =
      "min-w-0 truncate sat-type-body text-[var(--sat-text-primary)]";
    const badgeEl = document.createElement("span");
    badgeEl.className =
      "shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-muted)]";
    badgeEl.hidden = true;
    titleWrap.append(nameEl, badgeEl);

    const showLabel = document.createElement("label");
    showLabel.htmlFor = "recovery-show-changes";
    showLabel.className =
      "flex shrink-0 cursor-default items-center gap-2 sat-type-compact font-normal text-[var(--sat-text-muted)]";
    showLabel.textContent = "Show changes";

    const showSwitch = mountVanillaSwitch({
      id: "recovery-show-changes",
      checked: false,
      onCheckedChange: (checked) => {
        controller.setShowDiff(checked);
      },
    });

    const copyButton = mountVanillaButton({
      type: "button",
      className: OUTLINE_SM_CLASS,
      onClick: () => {
        void handleCopy();
      },
    });
    copyButton.element.textContent = "Copy";

    const restoreButton = mountVanillaButton({
      type: "button",
      className: OUTLINE_SM_CLASS,
      onClick: () => {
        confirmRestore = true;
        render();
      },
    });
    restoreButton.element.textContent = "Restore";

    const closeButton = mountVanillaButton({
      type: "button",
      ariaLabel: "Close",
      className: GHOST_ICON_CLASS,
      onClick: () => closeModal(),
    });
    const closeIcon = createIconSvg("x", { size: 14 });
    if (closeIcon) closeButton.element.appendChild(closeIcon);

    header.append(
      titleWrap,
      showLabel,
      showSwitch.element,
      copyButton.element,
      restoreButton.element,
      closeButton.element,
    );
    section.appendChild(header);

    const restoreErrorEl = document.createElement("output");
    restoreErrorEl.setAttribute("role", "alert");
    restoreErrorEl.className =
      "block shrink-0 truncate border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-[var(--sat-state-danger)]";
    restoreErrorEl.hidden = true;
    section.appendChild(restoreErrorEl);

    const previewHost = document.createElement("div");
    previewHost.className = "flex min-h-0 flex-1 flex-col";
    section.appendChild(previewHost);
    const preview = mountFileRecoveryPreview(previewHost, {
      preview: { status: "idle" },
      showDiff: false,
      diff: { status: "idle" },
      diffFrom: null,
      diffTo: null,
      onRetry: () => controller.reloadPreview(),
    });

    refs = {
      nameEl,
      badgeEl,
      showSwitch,
      copyButton,
      restoreButton,
      closeButton,
      restoreErrorEl,
      column,
      previewHost,
      preview,
    };
    render();
  };

  dialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: CONTENT_CLASS,
    overlayClassName: DIALOG_OVERLAY_CLASS,
    contentAttributes: {
      "data-recovery-root": "",
      "data-slot": "dialog-content",
    },
    overlayAttributes: { "data-slot": "dialog-backdrop" },
    onOpenChange: (open) => {
      if (destroyed) return;
      if (!open) closeModal();
    },
    onContentChange: (content) => {
      if (content) buildContent(content);
      else teardownContent();
    },
  });

  confirmDialog = mountConfirmDialog({
    open: false,
    onOpenChange: () => {},
    title: "Restore this version?",
    description: "",
    confirmLabel: "Restore",
    onConfirm: async () => {},
  });

  const unsubscribe = controller.subscribe(render);

  const syncOpen = (): void => {
    if (destroyed) return;
    if (
      internalOpen === options.open &&
      internalInitialPath === options.initialPath
    ) {
      return;
    }
    internalOpen = options.open;
    internalInitialPath = options.initialPath;
    if (internalOpen) {
      controller.setOpen(true, options.initialPath);
      dialog.setOpen(true);
      render();
    } else {
      confirmRestore = false;
      clearCopyTimer();
      copied = false;
      controller.setOpen(false, options.initialPath);
      dialog.setOpen(false);
      render();
    }
  };

  syncOpen();
  render();

  return {
    update(next) {
      if (destroyed) return;
      const previousInitial = options.initialPath;
      options = { ...options, ...next };
      if (
        next.open !== undefined &&
        next.open === internalOpen &&
        next.initialPath === undefined &&
        previousInitial === options.initialPath
      ) {
        // still refresh callbacks in options above
      }
      syncOpen();
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearCopyTimer();
      unsubscribe();
      controller.destroy();
      confirmDialog.destroy();
      dialog.destroy();
      teardownContent();
    },
  };
}
