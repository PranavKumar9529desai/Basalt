/**
 * Native context menu for the File Explorer tree over `mountVanillaMenu`
 * (ADR-0151). Anchors at the pointer coordinates via an invisible fixed
 * trigger element and exposes `data-slot="context-menu-content"` for probes.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

export type FileExplorerMenuTargetKind = "file" | "folder" | "root";
export type ExplorerCopyAsFormat = "wikilink" | "markdown" | "path" | "url";

export interface FileExplorerMenuState {
  readonly open: boolean;
  readonly anchor: { readonly x: number; readonly y: number } | null;
  readonly targetKind: FileExplorerMenuTargetKind | null;
  readonly isMultiSelect: boolean;
  readonly canPaste: boolean;
  readonly showBookmark: boolean;
  readonly isBookmarked: boolean;
}

export interface FileExplorerMenuCallbacks {
  onOpenChange: (open: boolean) => void;
  onNewNote: () => void;
  onNewFolder: () => void;
  onCut: () => void;
  onPaste: () => void;
  onRename: () => void;
  onDelete: () => void;
  onCopyPath: () => void;
  onCopyAs: (format: ExplorerCopyAsFormat) => void;
  onBookmark?: () => void;
}

export interface FileExplorerContextMenuHandle {
  update(state: FileExplorerMenuState): void;
  destroy(): void;
}

function menuIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, {
    size: 14,
    stroke: 1.75,
    className: "shrink-0",
  });
}

function buildMenuItems(state: FileExplorerMenuState): VanillaMenuEntry[] {
  const isRoot = state.targetKind === "root";
  const isFile = state.targetKind === "file";
  const canCreate = state.targetKind !== null;

  if (state.isMultiSelect) {
    return [
      { value: "cut", label: "Cut", disabled: isRoot, icon: menuIcon("cut") },
      {
        value: "delete",
        label: "Delete",
        disabled: isRoot,
        destructive: true,
        icon: menuIcon("trash"),
      },
    ];
  }

  const items: VanillaMenuEntry[] = [
    {
      value: "new-note",
      label: "New Note",
      disabled: !canCreate,
      icon: menuIcon("file-plus"),
    },
    {
      value: "new-folder",
      label: "New Folder",
      disabled: !canCreate,
      icon: menuIcon("folder-plus"),
    },
    { kind: "separator", id: "sep-edit" },
    { value: "cut", label: "Cut", disabled: isRoot, icon: menuIcon("cut") },
    {
      value: "paste",
      label: "Paste",
      disabled: isFile || !state.canPaste,
      icon: menuIcon("copy"),
    },
    {
      value: "delete",
      label: "Delete",
      disabled: isRoot,
      destructive: true,
      icon: menuIcon("trash"),
    },
    { kind: "separator", id: "sep-nav" },
    {
      value: "open-side",
      label: "Open to the Side",
      disabled: true,
      icon: menuIcon("arrow-right"),
    },
    {
      value: "open-window",
      label: "Open in New Window",
      disabled: true,
      icon: menuIcon("window"),
    },
    {
      value: "rename",
      label: "Rename",
      disabled: isRoot,
      icon: menuIcon("pencil"),
    },
  ];

  if (state.showBookmark) {
    items.push({
      value: "bookmark",
      label: state.isBookmarked ? "Remove Bookmark" : "Bookmark",
      disabled: isRoot,
      icon: menuIcon("bookmark"),
    });
  }

  items.push(
    {
      value: "copy-path",
      label: "Copy Path",
      disabled: isRoot,
      icon: menuIcon("copy"),
    },
    { kind: "separator", id: "sep-copy-as" },
    {
      value: "copy-as:wikilink",
      label: "Copy as Wikilink",
      disabled: isRoot,
      icon: menuIcon("brackets"),
    },
    {
      value: "copy-as:markdown",
      label: "Copy as Markdown",
      disabled: isRoot,
      icon: menuIcon("markdown"),
    },
    {
      value: "copy-as:path",
      label: "Copy as Path",
      disabled: isRoot,
      icon: menuIcon("copy"),
    },
    {
      value: "copy-as:url",
      label: "Copy as URL",
      disabled: isRoot,
      icon: menuIcon("link"),
    },
    { kind: "separator", id: "sep-reveal" },
    {
      value: "reveal-explorer",
      label: "Reveal in Explorer",
      disabled: true,
      icon: menuIcon("window"),
    },
  );
  return items;
}

export function createFileExplorerContextMenu(
  callbacks: FileExplorerMenuCallbacks,
): FileExplorerContextMenuHandle {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.setAttribute("data-file-tree-menu-anchor", "");
  anchorEl.tabIndex = -1;
  anchorEl.style.position = "fixed";
  anchorEl.style.width = "0px";
  anchorEl.style.height = "0px";
  anchorEl.style.pointerEvents = "none";
  anchorEl.style.left = "0px";
  anchorEl.style.top = "0px";
  document.body.appendChild(anchorEl);

  let destroyed = false;

  const dispatchAction = (value: string) => {
    switch (value) {
      case "new-note":
        callbacks.onNewNote();
        break;
      case "new-folder":
        callbacks.onNewFolder();
        break;
      case "cut":
        callbacks.onCut();
        break;
      case "paste":
        callbacks.onPaste();
        break;
      case "rename":
        callbacks.onRename();
        break;
      case "delete":
        callbacks.onDelete();
        break;
      case "bookmark":
        callbacks.onBookmark?.();
        break;
      case "copy-path":
        callbacks.onCopyPath();
        break;
      case "copy-as:wikilink":
        callbacks.onCopyAs("wikilink");
        break;
      case "copy-as:markdown":
        callbacks.onCopyAs("markdown");
        break;
      case "copy-as:path":
        callbacks.onCopyAs("path");
        break;
      case "copy-as:url":
        callbacks.onCopyAs("url");
        break;
      default:
        break;
    }
  };

  const menu: VanillaMenu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: anchorEl,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "File explorer menu",
    },
    items: [],
    onOpenChange: (open) => {
      if (!destroyed) callbacks.onOpenChange(open);
    },
    onAction: (value) => {
      if (!destroyed) dispatchAction(value);
    },
  });

  return {
    update(state) {
      if (destroyed) return;
      if (state.anchor) {
        anchorEl.style.left = `${state.anchor.x}px`;
        anchorEl.style.top = `${state.anchor.y}px`;
      }
      menu.update({
        open: Boolean(state.open && state.targetKind !== null),
        items: state.targetKind ? buildMenuItems(state) : [],
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      menu.destroy();
      anchorEl.remove();
    },
  };
}
