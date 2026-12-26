import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { buildVaultFolderRows, resolveMoveTargets } from "../../lib/folderMove";
import type { FolderPathRow } from "../../types";
import { mountFolderMovePicker } from "./folderMovePicker";

export interface FolderSelectionControlsOptions {
  readonly getSelectedPaths: () => readonly string[];
  readonly getRows: () => readonly FolderPathRow[];
  readonly listFolders?: () => readonly string[] | undefined;
  readonly onMove: (sourcePaths: string[], folderPath: string) => void;
  readonly onDelete: () => void;
  readonly onClear: () => void;
  readonly onSelectAll: () => void;
}

export interface FolderSelectionControlsHandle {
  readonly element: HTMLDivElement;
  update(): void;
  destroy(): void;
}

/** Native multi-select action bar replacing the toolbar while rows are selected. */
export function mountFolderSelectionControls(
  options: FolderSelectionControlsOptions,
): FolderSelectionControlsHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let movePopover: VanillaPopover | null = null;
  let moveBtn!: VanillaControl<VanillaButtonOptions>;
  let activePicker: ReturnType<typeof mountFolderMovePicker> | null = null;

  const root = document.createElement("div");
  root.className = "shrink-0";

  const bar = document.createElement("div");
  bar.dataset.folderToolbar = "true";
  bar.dataset.folderToolbarSelection = "true";
  bar.className =
    "flex h-[var(--sat-chrome-header-height)] items-center gap-2 px-3";

  const summary = document.createElement("div");
  summary.className = "flex min-w-0 flex-1 items-center gap-2";
  const countEl = document.createElement("span");
  countEl.dataset.folderSelectionCount = "true";
  countEl.className =
    "sat-type-compact font-medium text-[var(--sat-text-primary)]";
  const selectAllBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Select all",
    className:
      "inline-flex h-6 items-center rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (!destroyed) options.onSelectAll();
    },
  });
  selectAllBtn.element.textContent = "Select all";
  disposables.add(() => selectAllBtn.destroy());
  summary.append(countEl, selectAllBtn.element);

  const actions = document.createElement("div");
  actions.className = "flex shrink-0 items-center gap-1";

  moveBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Move to…",
    className:
      "inline-flex h-6 items-center gap-1 rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:opacity-50",
  });
  const folderIcon = createIconSvg("folder", { size: 14 });
  if (folderIcon) moveBtn.element.appendChild(folderIcon);
  const moveLabel = document.createElement("span");
  moveLabel.textContent = "Move to…";
  moveBtn.element.appendChild(moveLabel);
  disposables.add(() => moveBtn.destroy());

  const deleteBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Delete",
    className:
      "inline-flex h-6 items-center rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-state-danger)] hover:bg-[var(--sat-surface-3)]",
    onClick: () => {
      if (!destroyed) options.onDelete();
    },
  });
  deleteBtn.element.textContent = "Delete";
  disposables.add(() => deleteBtn.destroy());

  const doneBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Done",
    className:
      "inline-flex h-6 items-center rounded-[var(--sat-radius-md)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      if (!destroyed) options.onClear();
    },
  });
  doneBtn.element.textContent = "Done";
  disposables.add(() => doneBtn.destroy());

  const computeMoveTargets = (): FolderPathRow[] => {
    const selected = options.getSelectedPaths();
    const selectedSet = new Set(selected);
    const selectedRows = options
      .getRows()
      .filter((row) => selectedSet.has(row.path));
    const candidateFolders = buildVaultFolderRows(
      options.listFolders?.(),
      options.getRows(),
    );
    return resolveMoveTargets(selectedRows, candidateFolders);
  };

  movePopover = mountVanillaPopover({
    triggerEl: moveBtn.element,
    open: false,
    align: "end",
    side: "bottom",
    sideOffset: 4,
    className:
      "z-50 w-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (open) => {
      movePopover?.setOpen(open);
    },
    onContentChange: (content) => {
      activePicker?.destroy();
      activePicker = null;
      if (!content) return;
      content.replaceChildren();
      const targets = computeMoveTargets();
      if (targets.length === 0) return;
      const picker = mountFolderMovePicker({
        folders: targets,
        searchPlaceholder: "Filter folders…",
        listLabel: "Destination folders",
        emptyMessage: "No folders match",
        filterThreshold: 8,
        maxHeightClassName: "max-h-64",
        onEscape: () => {
          movePopover?.setOpen(false);
          moveBtn.element.focus();
        },
        onSelect: (folderPath) => {
          movePopover?.setOpen(false);
          options.onMove([...options.getSelectedPaths()], folderPath);
        },
      });
      activePicker = picker;
      content.appendChild(picker.element);
    },
  });
  disposables.add(() => movePopover?.destroy());

  actions.append(moveBtn.element, deleteBtn.element, doneBtn.element);
  bar.append(summary, actions);
  root.appendChild(bar);

  const update = () => {
    if (destroyed) return;
    const count = options.getSelectedPaths().length;
    countEl.textContent = `${count} selected`;
    const movable = computeMoveTargets().length > 0;
    moveBtn.update({ disabled: !movable });
  };
  update();

  return {
    element: root,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      activePicker?.destroy();
      activePicker = null;
      disposables.dispose();
      root.remove();
    },
  };
}
