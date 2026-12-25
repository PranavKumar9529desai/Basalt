import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaPopover,
  type VanillaMenu,
  type VanillaMenuItemEntry,
  type VanillaMenuEntry,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { dirname, folderUriFor } from "@workspace/utils";
import { DisposableStore } from "@workspace/utils/pure";
import {
  buildVaultFolderRows,
  resolveMoveTargets,
} from "../../lib/folderMove";
import type { FolderPathRow, FolderViewEntry } from "../../types";
import { mountFolderMovePicker } from "./folderMovePicker";

export interface FolderEntryMenuOptions {
  readonly getFolderRows: () => readonly FolderPathRow[];
  readonly listFolders?: () => readonly string[] | undefined;
  readonly onOpenTarget: (path: string, mode: "current" | "tab" | "split") => void;
  readonly onRename: (entry: FolderViewEntry) => void;
  readonly onDuplicate: (entry: FolderViewEntry) => void;
  readonly onMoveToFolder: (sourcePath: string, targetFolderPath: string) => void;
  readonly onRevealFolder?: (folderPath: string) => void;
  readonly onDelete: (entry: FolderViewEntry) => void;
}

export interface FolderEntryMenuHandle {
  open(entry: FolderViewEntry, anchor: HTMLElement): void;
  close(): void;
  destroy(): void;
}

interface MenuTarget {
  entry: FolderViewEntry;
  anchor: HTMLElement;
}

/** Native entry context/actions menu with a move-target picker view. */
export function mountFolderEntryMenu(
  options: FolderEntryMenuOptions,
): FolderEntryMenuHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let menuTarget: MenuTarget | null = null;
  let movePopover: VanillaPopover | null = null;
  let activePicker: ReturnType<typeof mountFolderMovePicker> | null = null;

  const makeAnchor = (): HTMLDivElement => {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.tabIndex = -1;
    el.style.position = "fixed";
    el.style.width = "0px";
    el.style.height = "0px";
    el.style.pointerEvents = "none";
    el.style.left = "0px";
    el.style.top = "0px";
    document.body.appendChild(el);
    return el;
  };
  const anchorEl = makeAnchor();
  const moveAnchorEl = makeAnchor();

  const moveTargetsFor = (entry: FolderViewEntry): FolderPathRow[] => {
    const candidateFolders = buildVaultFolderRows(
      options.listFolders?.(),
      options.getFolderRows(),
    );
    return resolveMoveTargets([entry], candidateFolders);
  };

  const closeMovePopover = () => {
    activePicker?.destroy();
    activePicker = null;
    movePopover?.destroy();
    movePopover = null;
  };

  const closeMenu = () => {
    menuTarget = null;
    menu.setOpen(false);
  };

  const positionAnchor = (anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    for (const el of [anchorEl, moveAnchorEl]) {
      el.style.left = `${rect.left}px`;
      el.style.top = `${rect.bottom}px`;
    }
  };

  const buildItems = (entry: FolderViewEntry): VanillaMenuEntry[] => {
    const items: VanillaMenuEntry[] = [];
    const pushItem = (
      value: string,
      label: string,
      icon: string,
      extra?: Partial<VanillaMenuItemEntry>,
    ) => {
      items.push({
        value,
        label,
        icon: createIconSvg(icon, { size: 14 }),
        ...extra,
      });
    };
    pushItem("rename", "Rename", "pencil");
    if (moveTargetsFor(entry).length > 0) {
      pushItem("move", "Move to…", "folder", { closeOnSelect: false });
    }
    if (!entry.is_folder) {
      pushItem("duplicate", "Duplicate", "copy");
    }
    items.push({ kind: "separator" });
    pushItem("open", "Open", entry.is_folder ? "folder-open" : "file-text");
    pushItem("open-tab", "Open in new tab", "link-new-tab");
    if (!entry.is_folder) {
      pushItem("open-split", "Open to the right", "square-split-horizontal");
    }
    if (options.onRevealFolder) {
      pushItem("reveal", "Reveal in file explorer", "folder-open");
    }
    pushItem("copy-path", "Copy path", "copy");
    items.push({ kind: "separator" });
    pushItem("delete", "Delete", "trash", { destructive: true });
    return items;
  };

  const targetUriFor = (entry: FolderViewEntry): string =>
    entry.is_folder ? folderUriFor(entry.path) : entry.path;

  const menu: VanillaMenu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: anchorEl,
    side: "bottom",
    align: "end",
    sideOffset: 4,
    className:
      "z-50 min-w-44 max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    contentAttributes: {
      "data-slot": "context-menu-content",
      "data-folder-entry-menu": "true",
    },
    items: [],
    onOpenChange: (open) => {
      if (!open && menuTarget) menuTarget = null;
    },
    onAction: (value) => {
      const target = menuTarget;
      if (!target || destroyed) return;
      const { entry, anchor } = target;
      if (value === "move") {
        closeMenu();
        openMovePickerFor(entry, anchor);
        return;
      }
      closeMenu();
      switch (value) {
        case "rename":
          options.onRename(entry);
          break;
        case "duplicate":
          options.onDuplicate(entry);
          break;
        case "open":
          options.onOpenTarget(targetUriFor(entry), "current");
          break;
        case "open-tab":
          options.onOpenTarget(targetUriFor(entry), "tab");
          break;
        case "open-split":
          options.onOpenTarget(targetUriFor(entry), "split");
          break;
        case "reveal":
          options.onRevealFolder?.(
            entry.is_folder ? entry.path : dirname(entry.path),
          );
          break;
        case "copy-path":
          void navigator.clipboard?.writeText(entry.path);
          break;
        case "delete":
          options.onDelete(entry);
          break;
        default:
          break;
      }
    },
  });
  disposables.add(() => {
    closeMovePopover();
    menu.destroy();
    anchorEl.remove();
    moveAnchorEl.remove();
  });

  const openMovePickerFor = (entry: FolderViewEntry, anchor: HTMLElement) => {
    closeMovePopover();
    const targets = moveTargetsFor(entry);
    if (targets.length === 0) return;
    positionAnchor(anchor);
    movePopover = mountVanillaPopover({
      triggerEl: moveAnchorEl,
      open: true,
      align: "end",
      side: "bottom",
      sideOffset: 4,
      className:
        "z-50 w-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 shadow-[var(--sat-shadow-lg)] outline-hidden",
      onOpenChange: (open) => {
        if (open) movePopover?.setOpen(true);
        else {
          closeMovePopover();
          anchorEl.focus();
        }
      },
      onContentChange: (content) => {
        activePicker?.destroy();
        activePicker = null;
        if (!content) return;
        content.replaceChildren();
        const view = document.createElement("div");
        view.dataset.folderMoveView = "true";
        view.className = "flex flex-col gap-1";
        const back = mountVanillaButton({
          type: "button",
          ariaLabel: "Back to actions",
          className:
            "inline-flex h-6 items-center gap-1 rounded-[var(--sat-radius-md)] px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
          onClick: () => {
            closeMovePopover();
            openMenu(entry, anchor);
          },
        });
        const chevron = createIconSvg("chevron-left", { size: 14 });
        if (chevron) back.element.appendChild(chevron);
        const backLabel = document.createElement("span");
        backLabel.textContent = "Move to…";
        back.element.appendChild(backLabel);
        disposables.add(() => back.destroy());
        view.appendChild(back.element);
        const picker = mountFolderMovePicker({
          folders: targets,
          searchPlaceholder: "Filter folders…",
          listLabel: "Destination folders",
          emptyMessage: "No folders match",
          filterThreshold: 8,
          maxHeightClassName: "max-h-64",
          onEscape: () => {
            closeMovePopover();
            anchorEl.focus();
          },
          onArrowLeft: () => {
            closeMovePopover();
            openMenu(entry, anchor);
          },
          onSelect: (folderPath) => {
            closeMovePopover();
            options.onMoveToFolder(entry.path, folderPath);
          },
        });
        activePicker = picker;
        view.appendChild(picker.element);
        content.appendChild(view);
      },
    });
  };

  const openMenu = (entry: FolderViewEntry, anchor: HTMLElement) => {
    if (destroyed) return;
    closeMovePopover();
    menuTarget = { entry, anchor };
    positionAnchor(anchor);
    menu.update({ items: buildItems(entry) });
    menu.setOpen(true);
  };

  return {
    open(entry, anchor) {
      openMenu(entry, anchor);
    },
    close() {
      closeMovePopover();
      closeMenu();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
    },
  };
}
