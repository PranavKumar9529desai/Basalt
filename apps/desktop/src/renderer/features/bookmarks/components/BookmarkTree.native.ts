/**
 * Native bookmark tree (ADR-0151): recursive groups with collapse/rename/
 * delete context menus over the vanilla primitives and shared presentation
 * store, plus pure leaf/collision derivations for the dock header.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { LeafMode } from "@workspace/utils";
import type { BookmarkService } from "../lib/bookmarkService";
import type { BookmarksCollapsedStore } from "../lib/collapsedStore";
import type { BookmarkGroupItem, BookmarkItem } from "../types";
import type { BookmarkViewsLike } from "./BookmarkIcon.native";
import {
  bookmarkTitleKey,
  createBookmarkItemRowElement,
  type BookmarkRowHandle,
} from "./BookmarkItemRow.native";
import { attachBookmarkContextMenu } from "./BookmarkRowContextMenu";

export interface BookmarkTreeOptions {
  items: BookmarkItem[];
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys: ReadonlySet<string>;
  activePath?: string | null;
  views?: BookmarkViewsLike | null;
  service: BookmarkService;
  collapsed: BookmarksCollapsedStore;
}

export interface BookmarkTreeHandle {
  readonly element: HTMLElement;
  update(next: BookmarkTreeOptions): void;
  destroy(): void;
}

export function countBookmarkLeaves(items: readonly BookmarkItem[]): number {
  return items.reduce(
    (total, item) =>
      total + (item.type === "group" ? countBookmarkLeaves(item.items) : 1),
    0,
  );
}

export function collectCollisionTitles(
  items: readonly BookmarkItem[],
): ReadonlySet<string> {
  const counts = new Map<string, number>();
  const visit = (nodes: readonly BookmarkItem[]): void => {
    for (const node of nodes) {
      if (node.type === "group") {
        visit(node.items);
        continue;
      }
      const key = bookmarkTitleKey(node);
      if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  };
  visit(items);
  return new Set(
    [...counts].filter(([, count]) => count > 1).map(([key]) => key),
  );
}

function menuIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, className: "shrink-0" });
}

function createBookmarkGroupRowElement(
  group: BookmarkGroupItem,
  options: BookmarkTreeOptions,
): BookmarkRowHandle {
  const root = document.createElement("div");
  root.className = "flex flex-col";
  const headerWrap = document.createElement("div");
  headerWrap.className = "w-full";
  root.appendChild(headerWrap);

  let store = new DisposableStore();
  let childHandles: BookmarkRowHandle[] = [];
  let destroyed = false;
  let isRenaming = false;
  let cancelled = false;
  let renameValue = group.title;
  const descendantCount = countBookmarkLeaves(group.items);

  const toggleCollapse = (): void => {
    if (destroyed) return;
    options.collapsed.getState().toggleGroupCollapse(group.id);
  };

  const finishRename = (): void => {
    if (destroyed) return;
    isRenaming = false;
    renderHeader();
  };

  const commitRename = (value: string): void => {
    if (cancelled || !isRenaming) return;
    cancelled = true;
    const trimmed = value.trim();
    if (trimmed && trimmed !== group.title) {
      void options.service.renameBookmark(group.id, trimmed).then(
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
    renderHeader();
  };

  const renderHeader = (): void => {
    if (destroyed) return;
    store.dispose();
    store = new DisposableStore();
    headerWrap.replaceChildren();
    if (isRenaming) {
      const form = document.createElement("form");
      form.className = "flex items-center gap-1.5 px-2 py-0.5";
      const folderIcon = createIconSvg("folder", {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      if (folderIcon) form.appendChild(folderIcon);
      const input = mountVanillaInput({
        type: "text",
        value: renameValue,
        ariaLabel: `Rename group "${group.title}"`,
        className:
          "h-6 sat-type-compact px-1 py-0 bg-transparent border-0 focus-visible:ring-0",
        onValueChange: (value) => {
          renameValue = value;
          input.update({ value });
        },
      });
      const inputEl = input.element as HTMLInputElement;
      inputEl.addEventListener("input", () => {
        renameValue = inputEl.value;
      });
      inputEl.addEventListener("change", () => {
        renameValue = inputEl.value;
      });
      inputEl.addEventListener("keydown", (event) => {
        if (destroyed) return;
        const key = (event as KeyboardEvent).key;
        if (key === "Escape") {
          event.preventDefault();
          cancelled = true;
          isRenaming = false;
          renderHeader();
        } else if (key === "Enter") {
          event.preventDefault();
          commitRename(inputEl.value);
        }
      });
      inputEl.addEventListener("blur", () => {
        if (isRenaming) commitRename(inputEl.value);
      });
      const submit = mountVanillaButton({
        type: "submit",
        ariaLabel: `Confirm rename of group "${group.title}"`,
        attributes: { tabindex: -1 },
        className: "sr-only",
        onClick: () => commitRename(inputEl.value),
      });
      submit.element.textContent = "Confirm";
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        commitRename(inputEl.value);
      });
      store.add(() => input.destroy());
      store.add(() => submit.destroy());
      form.append(inputEl, submit.element);
      headerWrap.appendChild(form);
      inputEl.focus();
      return;
    }

    const collapsedGroups = options.collapsed.getState().collapsedGroups;
    const isCollapsed = Boolean(collapsedGroups[group.id]);
    const row = document.createElement("div");
    row.className =
      "flex h-[26px] items-center gap-0.5 rounded-[var(--sat-radius-sm)] px-1 hover:bg-[var(--sat-surface-2)] sat-type-compact select-none";

    const toggleButton = mountVanillaButton({
      type: "button",
      ariaLabel: `Toggle group "${group.title}"`,
      attributes: { "aria-expanded": String(!isCollapsed) },
      className:
        "inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center p-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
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
      ariaLabel: `${group.title} ${descendantCount}`,
      className:
        "flex h-full min-w-0 flex-1 cursor-pointer items-center justify-start gap-1.5 px-0.5 text-left font-medium text-[var(--sat-text-primary)] hover:bg-transparent",
      onClick: toggleCollapse,
    });
    const folderIcon = createIconSvg("folder", {
      size: 14,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
    if (folderIcon) titleButton.element.appendChild(folderIcon);
    const label = document.createElement("span");
    label.className = "min-w-0 flex-1 truncate";
    label.textContent = group.title;
    const count = document.createElement("span");
    count.className =
      "ml-auto shrink-0 pr-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
    count.textContent = String(descendantCount);
    titleButton.element.append(label, count);
    store.add(() => titleButton.destroy());
    row.append(toggleButton.element, titleButton.element);
    headerWrap.appendChild(row);
  };

  const detachMenu = attachBookmarkContextMenu(
    headerWrap,
    () => [
      {
        value: "new-subgroup",
        label: "New sub-group",
        icon: menuIcon("folder-plus"),
      },
      { kind: "separator", id: "sep" },
      { value: "rename", label: "Rename", icon: menuIcon("edit") },
      {
        value: "delete",
        label: "Delete group",
        destructive: true,
        icon: menuIcon("trash"),
      },
    ],
    (value) => {
      if (value === "new-subgroup") {
        void options.service.createGroup("New Group", group.id);
      } else if (value === "rename") {
        startRename();
      } else if (value === "delete") {
        void options.service.removeBookmark(group.id);
      }
    },
  );

  const render = (): void => {
    if (destroyed) return;
    for (const handle of childHandles) handle.destroy();
    childHandles = [];
    renderHeader();
    const collapsedGroups = options.collapsed.getState().collapsedGroups;
    const isCollapsed = Boolean(collapsedGroups[group.id]);
    if (isCollapsed) return;
    const children = document.createElement("div");
    children.className =
      "ml-3 pl-1.5 border-l border-[var(--sat-layout-border)]";
    if (group.items.length === 0) {
      const empty = document.createElement("div");
      empty.className =
        "px-2 py-1 sat-type-label text-[var(--sat-text-muted)] italic";
      empty.textContent = "Empty group";
      children.appendChild(empty);
    } else {
      renderNodes(group.items, children, options, childHandles);
    }
    root.appendChild(children);
  };

  render();

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detachMenu();
      store.dispose();
      for (const handle of childHandles) handle.destroy();
      childHandles = [];
      root.remove();
    },
  };
}

function renderNodes(
  items: readonly BookmarkItem[],
  container: HTMLElement,
  options: BookmarkTreeOptions,
  out: BookmarkRowHandle[],
): void {
  for (const item of items) {
    const handle =
      item.type === "group"
        ? createBookmarkGroupRowElement(item, options)
        : createBookmarkItemRowElement(item, options);
    out.push(handle);
    container.appendChild(handle.element);
  }
}

export function mountBookmarkTree(
  containerEl: HTMLElement,
  initialOptions: BookmarkTreeOptions,
): BookmarkTreeHandle {
  const element = document.createElement("div");
  element.className = "flex flex-col gap-px";
  containerEl.appendChild(element);
  let options = initialOptions;
  let handles: BookmarkRowHandle[] = [];
  let destroyed = false;

  const render = (): void => {
    if (destroyed) return;
    for (const handle of handles) handle.destroy();
    handles = [];
    element.replaceChildren();
    renderNodes(options.items, element, options, handles);
  };

  const unsubscribe = options.collapsed.subscribe(() => render());
  render();

  return {
    element,
    update(next) {
      if (destroyed) return;
      options = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      for (const handle of handles) handle.destroy();
      handles = [];
      element.remove();
    },
  };
}
