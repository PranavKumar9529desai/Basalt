/**
 * Native bookmark item row (ADR-0151): keyed row handle with in-place
 * `update()`, broken-path indicator, shared context-menu delegation, and
 * agent-legible inline rename form over `mountVanillaButton`/`mountVanillaInput`.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaTooltip,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { basename, dirname, stemOf } from "@workspace/ui";
import type { LeafMode } from "@workspace/utils";
import type { BookmarkService } from "../lib/bookmarkService";
import type { BookmarkItem } from "../types";
import { createBookmarkIcon, type BookmarkViewsLike } from "./BookmarkIcon.native";
import type { SharedBookmarkContextMenu } from "./BookmarkRowContextMenu";

export interface BookmarkRowOptions {
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys?: ReadonlySet<string>;
  activePath?: string | null;
  views?: BookmarkViewsLike | null;
  service: BookmarkService;
  hasPath?: (path: string) => boolean;
  contextMenu?: SharedBookmarkContextMenu;
  parentGroupId?: string | null;
  index?: number;
}

export interface BookmarkRowHandle {
  readonly element: HTMLElement;
  update(item: BookmarkItem, options: BookmarkRowOptions): void;
  destroy(): void;
}

export function bookmarkDisplayTitle(item: BookmarkItem): string {
  if (item.title) return item.title;
  switch (item.type) {
    case "file":
      return stemOf(item.path) || item.path;
    case "folder":
      return basename(item.path);
    case "search":
      return item.query;
    case "heading":
      return stemOf(item.path) || basename(item.path);
    case "group":
      return item.title;
  }
}

export function bookmarkTitleKey(item: BookmarkItem): string | null {
  return item.type === "file" || item.type === "heading"
    ? bookmarkDisplayTitle(item)
    : null;
}

function bookmarkFolderContext(item: BookmarkItem): string {
  return item.type === "file" || item.type === "heading"
    ? dirname(item.path)
    : "";
}

function bookmarkTypeContext(item: BookmarkItem): string {
  if (item.type === "heading") {
    return item.title
      ? `${stemOf(item.path)} § ${item.subpath}`
      : `§ ${item.subpath}`;
  }
  if (item.type === "search" && item.title) return `“${item.query}”`;
  return "";
}

function isBookmarkMissing(
  item: BookmarkItem,
  hasPath?: (path: string) => boolean,
): boolean {
  if (!hasPath) return false;
  if (item.type === "file" || item.type === "heading" || item.type === "folder") {
    return !hasPath(item.path);
  }
  return false;
}

function menuIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, className: "shrink-0" });
}

function rowSignature(item: BookmarkItem, options: BookmarkRowOptions): string {
  const displayTitle = bookmarkDisplayTitle(item);
  const titleKey = bookmarkTitleKey(item);
  const collides =
    titleKey !== null && (options.collisionKeys?.has(titleKey) ?? false);
  const isActive =
    (item.type === "file" || item.type === "heading") &&
    Boolean(options.activePath && item.path === options.activePath);
  const missing = isBookmarkMissing(item, options.hasPath);
  const target =
    item.type === "search"
      ? item.query
      : item.type === "heading"
        ? `${item.path}#${item.subpath}`
        : item.type === "group"
          ? item.title
          : item.path;
  return `${item.id}|${item.type}|${displayTitle}|${target}|${collides}|${isActive}|${missing}`;
}

export function createBookmarkItemRowElement(
  initialItem: BookmarkItem,
  initialOptions: BookmarkRowOptions,
): BookmarkRowHandle {
  const root = document.createElement("div");
  root.className = "flex flex-col";
  let item = initialItem;
  let options = initialOptions;
  let store = new DisposableStore();
  let isRenaming = false;
  let cancelled = false;
  let renameValue = "";
  let destroyed = false;
  let lastSig = "";

  const applyDragDataset = (): void => {
    root.dataset.bookmarkId = item.id;
    root.dataset.bookmarkWrapId = item.id;
    root.dataset.bookmarkType = "item";
    root.dataset.bookmarkParent = options.parentGroupId ?? "";
    root.dataset.bookmarkIndex = String(options.index ?? 0);
    root.dataset.bookmarkLabel = bookmarkDisplayTitle(item);
  };

  const startRename = (): void => {
    cancelled = false;
    renameValue = bookmarkDisplayTitle(item);
    isRenaming = true;
    render();
  };

  const finishRename = (): void => {
    if (destroyed) return;
    isRenaming = false;
    render();
  };

  const commitRename = (value: string): void => {
    if (cancelled || !isRenaming) return;
    cancelled = true;
    const displayTitle = bookmarkDisplayTitle(item);
    const trimmed = value.trim();
    if (trimmed && trimmed !== displayTitle) {
      void options.service.renameBookmark(item.id, trimmed).then(
        finishRename,
        finishRename,
      );
    } else {
      finishRename();
    }
  };

  const renderRename = (): void => {
    const displayTitle = bookmarkDisplayTitle(item);
    const form = document.createElement("form");
    form.className = "flex h-7 items-center gap-1.5 px-1";
    const icon = createBookmarkIcon(item, options.views);
    if (icon) form.appendChild(icon);
    const input = mountVanillaInput({
      type: "text",
      value: renameValue,
      ariaLabel: `Rename bookmark "${displayTitle}"`,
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
        render();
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
      ariaLabel: `Confirm rename of bookmark "${displayTitle}"`,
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
    root.replaceChildren(form);
    inputEl.focus();
  };

  const renderNormal = (): void => {
    const displayTitle = bookmarkDisplayTitle(item);
    const titleKey = bookmarkTitleKey(item);
    const collides =
      titleKey !== null && (options.collisionKeys?.has(titleKey) ?? false);
    const folderContext = collides ? bookmarkFolderContext(item) : "";
    const typeContext = bookmarkTypeContext(item);
    const isActive =
      (item.type === "file" || item.type === "heading") &&
      Boolean(options.activePath && item.path === options.activePath);
    const missing = isBookmarkMissing(item, options.hasPath);

    const row = document.createElement("div");
    row.dataset.bookmarkRow = "true";
    if (missing) row.dataset.missing = "true";
    row.className = `group relative flex h-7 items-center rounded-[var(--sat-radius-sm)] transition-colors hover:bg-[var(--sat-wash-hover)]${
      isActive ? " bg-[var(--sat-wash-active)]" : ""
    }`;

    const button = mountVanillaButton({
      type: "button",
      attributes: isActive ? { "aria-current": "page" } : undefined,
      className: `flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left justify-start select-none cursor-pointer outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]${
        missing
          ? " text-[var(--sat-text-muted)]"
          : " text-[var(--sat-text-primary)]"
      }${isActive ? " font-medium" : " font-normal"}`,
      onClick: () => options.onOpen(item),
    });
    const icon = createBookmarkIcon(
      item,
      options.views,
      missing
        ? "size-3.5 shrink-0 text-[var(--sat-state-warning)] opacity-80"
        : undefined,
    );
    if (icon) {
      icon.setAttribute("data-bookmark-icon", "true");
      button.element.appendChild(icon);
    }
    const label = document.createElement("span");
    label.className = "flex min-w-0 flex-1 items-baseline gap-1";
    const title = document.createElement("span");
    title.className = `min-w-0 truncate${missing ? " line-through opacity-75" : ""}`;
    title.textContent = displayTitle;
    label.appendChild(title);
    if (folderContext) {
      const folder = document.createElement("span");
      folder.className =
        "min-w-0 truncate sat-type-micro text-[var(--sat-text-muted)]";
      folder.textContent = ` · ${folderContext}`;
      label.appendChild(folder);
    }
    if (typeContext) {
      const context = document.createElement("span");
      context.className =
        "shrink-0 sat-type-micro text-[var(--sat-text-muted)]";
      context.textContent = ` · ${typeContext}`;
      label.appendChild(context);
    }
    button.element.appendChild(label);
    store.add(() => button.destroy());

    row.appendChild(button.element);

    if (missing) {
      const warn = document.createElement("span");
      warn.setAttribute("data-testid", "bookmark-missing-indicator");
      warn.className =
        "mr-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--sat-state-warning)]";
      const warnIcon = createIconSvg("alert-circle", {
        size: 12,
        className: "shrink-0",
      });
      if (warnIcon) warn.appendChild(warnIcon);
      const warnText =
        item.type === "folder"
          ? "Folder not found in vault"
          : "File not found in vault";
      const warnTip = mountVanillaTooltip({
        triggerEl: warn,
        text: warnText,
        side: "bottom",
        sideOffset: 4,
      });
      store.add(() => warnTip.destroy());
      row.appendChild(warn);
    }

    const removeButton = mountVanillaButton({
      type: "button",
      ariaLabel: `Remove bookmark "${displayTitle}"`,
      attributes: { "data-bookmark-action": "true" },
      className: `mr-0.5 inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:text-[var(--sat-state-danger)] outline-hidden focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]${
        missing ? " opacity-70" : " opacity-0"
      }`,
      onClick: (event) => {
        event?.stopPropagation();
        const id = item.id;
        const service = options.service;
        queueMicrotask(() => {
          void service.removeBookmark(id);
        });
      },
    });
    const trash = createIconSvg("trash", { size: 12, className: "shrink-0" });
    if (trash) removeButton.element.appendChild(trash);
    store.add(() => removeButton.destroy());
    const removeTip = mountVanillaTooltip({
      triggerEl: removeButton.element,
      text: "Remove bookmark",
      side: "bottom",
      sideOffset: 4,
    });
    store.add(() => removeTip.destroy());

    row.appendChild(removeButton.element);
    root.replaceChildren(row);
  };

  const render = (): void => {
    if (destroyed) return;
    applyDragDataset();
    lastSig = rowSignature(item, options);
    store.dispose();
    store = new DisposableStore();
    if (isRenaming) renderRename();
    else renderNormal();
  };

  const menuItems = (): VanillaMenuEntry[] => [
    {
      value: "open",
      label: "Open",
      icon: menuIcon("external-link"),
    },
    {
      value: "open-side",
      label: "Open to the side",
      icon: menuIcon("arrow-right"),
    },
    { kind: "separator", id: "sep" },
    { value: "rename", label: "Rename", icon: menuIcon("edit") },
    {
      value: "remove",
      label: "Remove bookmark",
      destructive: true,
      icon: menuIcon("trash"),
    },
  ];

  const onContextMenu = (raw: Event): void => {
    if (!options.contextMenu) return;
    options.contextMenu.openAt(raw as MouseEvent, menuItems(), (value) => {
      if (value === "open") options.onOpen(item);
      else if (value === "open-side") options.onOpen(item, { mode: "split" });
      else if (value === "rename") startRename();
      else if (value === "remove") void options.service.removeBookmark(item.id);
    });
  };
  root.addEventListener("contextmenu", onContextMenu);

  render();

  return {
    element: root,
    update(nextItem, nextOptions) {
      if (destroyed) return;
      item = nextItem;
      options = nextOptions;
      applyDragDataset();
      if (isRenaming) return;
      const nextSig = rowSignature(item, options);
      if (nextSig === lastSig) return;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener("contextmenu", onContextMenu);
      store.dispose();
      root.remove();
    },
  };
}

export function mountBookmarkItemRow(
  containerEl: HTMLElement,
  props: BookmarkRowOptions & { item: BookmarkItem },
): BookmarkRowHandle {
  const { item, ...options } = props;
  const handle = createBookmarkItemRowElement(item, options);
  containerEl.appendChild(handle.element);
  return handle;
}
