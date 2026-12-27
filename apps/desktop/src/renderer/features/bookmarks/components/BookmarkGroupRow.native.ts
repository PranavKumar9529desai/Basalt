/**
 * Native bookmark group row (ADR-0151): collapsible folder header with
 * inline rename, delete button, shared context-menu delegation, and keyed
 * recursive child reconciliation.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaTooltip,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { BookmarkGroupItem, BookmarkItem } from "../types";
import type { BookmarkRowHandle } from "./BookmarkItemRow.native";
import { mountBookmarkRenameForm } from "./BookmarkRenameForm";
import type { SharedBookmarkContextMenu } from "./BookmarkRowContextMenu";
import type { BookmarkTreeOptions } from "./BookmarkTree.native";

export interface InternalTreeContext {
  readonly options: BookmarkTreeOptions;
  readonly contextMenu: SharedBookmarkContextMenu;
  readonly parentGroupId: string | null;
  readonly index: number;
  readonly siblingCount: number;
}

export interface GroupRowHandle extends BookmarkRowHandle {
  updateGroup(group: BookmarkGroupItem, ctx: InternalTreeContext): void;
}

export type ReconcileChildrenFn = (
  items: readonly BookmarkItem[],
  container: HTMLElement,
  childMap: Map<string, BookmarkRowHandle>,
  options: BookmarkTreeOptions,
  contextMenu: SharedBookmarkContextMenu,
  parentGroupId: string | null,
) => void;

function menuIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, className: "shrink-0" });
}

export function createBookmarkGroupRowElement(
  initialGroup: BookmarkGroupItem,
  initialCtx: InternalTreeContext,
  reconcileChildren: ReconcileChildrenFn,
): GroupRowHandle {
  const root = document.createElement("div");
  root.className = "flex flex-col";
  const headerWrap = document.createElement("div");
  headerWrap.className = "w-full";
  root.appendChild(headerWrap);

  let group = initialGroup;
  let ctx = initialCtx;
  let store = new DisposableStore();
  let childrenEl: HTMLDivElement | null = null;
  let emptyEl: HTMLDivElement | null = null;
  const childMap = new Map<string, BookmarkRowHandle>();
  let destroyed = false;
  let isRenaming = false;
  let cancelled = false;
  let renameValue = group.title;
  let lastHeaderSig = "";

  const applyDragDataset = (): void => {
    root.dataset.bookmarkWrapId = group.id;
    headerWrap.dataset.bookmarkId = group.id;
    headerWrap.dataset.bookmarkType = "group";
    headerWrap.dataset.bookmarkParent = ctx.parentGroupId ?? "";
    headerWrap.dataset.bookmarkIndex = String(ctx.index);
    headerWrap.dataset.bookmarkChildCount = String(group.items.length);
    headerWrap.dataset.bookmarkLabel = group.title;
  };

  const toggleCollapse = (): void => {
    if (destroyed) return;
    const id = group.id;
    const collapsed = ctx.options.collapsed;
    // Defer so @ui-sdk/core finishes the button action before re-render disposes it.
    queueMicrotask(() => {
      collapsed.getState().toggleGroupCollapse(id);
    });
  };

  const finishRename = (): void => {
    if (destroyed) return;
    isRenaming = false;
    renderHeader(true);
  };

  const commitRename = (value: string): void => {
    if (cancelled || !isRenaming) return;
    cancelled = true;
    const trimmed = value.trim();
    if (trimmed && trimmed !== group.title) {
      void ctx.options.service.renameBookmark(group.id, trimmed).then(
        finishRename,
        finishRename,
      );
    } else {
      finishRename();
    }
  };

  const startRename = (): void => {
    cancelled = false;
    renameValue = group.title;
    isRenaming = true;
    renderHeader(true);
  };

  const headerSig = (isCollapsed: boolean): string =>
    `${group.id}|${group.title}|${isCollapsed}`;

  const renderHeader = (force = false): void => {
    if (destroyed) return;
    const collapsedGroups = ctx.options.collapsed.getState().collapsedGroups;
    const isCollapsed = Boolean(collapsedGroups[group.id]);
    const sig = headerSig(isCollapsed);
    if (!force && !isRenaming && sig === lastHeaderSig) return;
    lastHeaderSig = sig;

    store.dispose();
    store = new DisposableStore();
    headerWrap.replaceChildren();
    if (isRenaming) {
      const folderIcon = createIconSvg("folder", {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      const form = mountBookmarkRenameForm({
        icon: folderIcon,
        value: renameValue,
        inputLabel: `Rename group "${group.title}"`,
        confirmLabel: `Confirm rename of group "${group.title}"`,
        onValueChange: (value) => {
          renameValue = value;
        },
        onCommit: commitRename,
        onCancel: () => {
          cancelled = true;
          isRenaming = false;
          renderHeader(true);
        },
      });
      store.add(() => form.destroy());
      headerWrap.appendChild(form.element);
      form.inputEl.focus();
      return;
    }

    const row = document.createElement("div");
    row.dataset.bookmarkRow = "true";
    row.className =
      "group flex h-7 items-center gap-0.5 rounded-[var(--sat-radius-sm)] px-1 transition-colors hover:bg-[var(--sat-wash-hover)] sat-type-compact select-none";

    const toggleButton = mountVanillaButton({
      type: "button",
      ariaLabel: `Toggle group "${group.title}"`,
      attributes: {
        "aria-expanded": String(!isCollapsed),
        "data-bookmark-action": "true",
      },
      className:
        "inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] p-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      onClick: toggleCollapse,
    });
    const chevron = createIconSvg(
      isCollapsed ? "chevron-right" : "chevron-down",
      { size: 12 },
    );
    if (chevron) toggleButton.element.appendChild(chevron);
    store.add(() => toggleButton.destroy());

    const titleButton = mountVanillaButton({
      type: "button",
      ariaLabel: group.title,
      attributes: { "data-bookmark-open": "true" },
      className:
        "flex h-full min-w-0 flex-1 cursor-pointer items-center justify-start gap-1.5 rounded-[var(--sat-radius-sm)] px-0.5 text-left font-medium text-[var(--sat-text-primary)] hover:bg-transparent outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      onClick: toggleCollapse,
    });
    const folderIcon = createIconSvg("folder", {
      size: 14,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
    if (folderIcon) {
      folderIcon.setAttribute("data-bookmark-icon", "true");
      titleButton.element.appendChild(folderIcon);
    }
    const label = document.createElement("span");
    label.className = "min-w-0 flex-1 truncate";
    label.textContent = group.title;
    titleButton.element.appendChild(label);
    store.add(() => titleButton.destroy());

    const deleteButton = mountVanillaButton({
      type: "button",
      ariaLabel: `Delete group "${group.title}"`,
      attributes: { "data-bookmark-action": "true" },
      className:
        "inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-state-danger)] outline-hidden focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      onClick: (event) => {
        event?.stopPropagation();
        const id = group.id;
        const service = ctx.options.service;
        queueMicrotask(() => {
          void service.removeBookmark(id);
        });
      },
    });
    const trash = createIconSvg("trash", { size: 12, className: "shrink-0" });
    if (trash) deleteButton.element.appendChild(trash);
    store.add(() => deleteButton.destroy());
    const deleteTip = mountVanillaTooltip({
      triggerEl: deleteButton.element,
      text: "Delete group",
      side: "bottom",
      sideOffset: 4,
    });
    store.add(() => deleteTip.destroy());

    row.append(toggleButton.element, titleButton.element, deleteButton.element);
    headerWrap.appendChild(row);
  };

  const moveBy = (delta: -1 | 1): Promise<void> | null => {
    if (destroyed) return null;
    if (
      (delta < 0 && ctx.index <= 0) ||
      (delta > 0 && ctx.index >= ctx.siblingCount - 1)
    ) {
      return null;
    }
    const targetIndex = delta < 0 ? ctx.index - 1 : ctx.index + 2;
    return ctx.options.service
      .moveBookmark(group.id, ctx.parentGroupId, targetIndex)
      .then(() => {
        if (destroyed) return;
        headerWrap
          .querySelector<HTMLElement>('[data-bookmark-open="true"]')
          ?.focus();
      });
  };

  const onMoveKey = (raw: Event): void => {
    const event = raw as KeyboardEvent;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    if (isRenaming) return;
    event.preventDefault();
    event.stopPropagation();
    void moveBy(event.key === "ArrowUp" ? -1 : 1);
  };

  const menuItems = (): VanillaMenuEntry[] => {
    const entries: VanillaMenuEntry[] = [
      {
        value: "new-subgroup",
        label: "New sub-group",
        icon: menuIcon("folder-plus"),
      },
      { kind: "separator", id: "sep" },
    ];
    if (ctx.index > 0) {
      entries.push({
        value: "move-up",
        label: "Move up",
        icon: menuIcon("arrow-up"),
      });
    }
    if (ctx.index < ctx.siblingCount - 1) {
      entries.push({
        value: "move-down",
        label: "Move down",
        icon: menuIcon("arrow-down"),
      });
    }
    if (entries.length > 2) entries.push({ kind: "separator", id: "sep-move" });
    entries.push(
      { value: "rename", label: "Rename", icon: menuIcon("edit") },
      {
        value: "delete",
        label: "Delete group",
        destructive: true,
        icon: menuIcon("trash"),
      },
    );
    return entries;
  };

  const onContextMenu = (raw: Event): void => {
    ctx.contextMenu.openAt(raw as MouseEvent, menuItems(), (value) => {
      if (value === "new-subgroup") {
        void ctx.options.service.createGroup("New Group", group.id);
      } else if (value === "move-up") {
        void moveBy(-1);
      } else if (value === "move-down") {
        void moveBy(1);
      } else if (value === "rename") {
        startRename();
      } else if (value === "delete") {
        void ctx.options.service.removeBookmark(group.id);
      }
    });
  };
  headerWrap.addEventListener("contextmenu", onContextMenu);
  headerWrap.addEventListener("keydown", onMoveKey);

  const destroyChildren = (): void => {
    for (const handle of childMap.values()) handle.destroy();
    childMap.clear();
    emptyEl?.remove();
    emptyEl = null;
    childrenEl?.remove();
    childrenEl = null;
  };

  const renderChildren = (): void => {
    const isCollapsed = Boolean(
      ctx.options.collapsed.getState().collapsedGroups[group.id],
    );
    if (isCollapsed) {
      destroyChildren();
      return;
    }
    if (!childrenEl) {
      childrenEl = document.createElement("div");
      childrenEl.className =
        "ml-3 pl-1.5 border-l border-[var(--sat-layout-border-subtle)]";
      root.appendChild(childrenEl);
    }
    if (group.items.length === 0) {
      for (const handle of childMap.values()) handle.destroy();
      childMap.clear();
      if (!emptyEl) {
        emptyEl = document.createElement("div");
        emptyEl.className =
          "px-2 py-1 sat-type-label text-[var(--sat-text-muted)]";
        emptyEl.textContent = "Empty group";
      }
      if (emptyEl.parentElement !== childrenEl) {
        childrenEl.replaceChildren(emptyEl);
      }
      return;
    }
    if (emptyEl) {
      emptyEl.remove();
      emptyEl = null;
    }
    reconcileChildren(
      group.items,
      childrenEl,
      childMap,
      ctx.options,
      ctx.contextMenu,
      group.id,
    );
  };

  const sync = (): void => {
    if (destroyed) return;
    applyDragDataset();
    renderHeader(false);
    renderChildren();
  };

  sync();

  return {
    element: root,
    updateGroup(nextGroup, nextCtx) {
      group = nextGroup;
      ctx = nextCtx;
      sync();
    },
    update() {
      sync();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      headerWrap.removeEventListener("contextmenu", onContextMenu);
      headerWrap.removeEventListener("keydown", onMoveKey);
      store.dispose();
      destroyChildren();
      root.remove();
    },
  };
}
