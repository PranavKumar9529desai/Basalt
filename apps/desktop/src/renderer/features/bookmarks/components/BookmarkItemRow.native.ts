/**
 * Native bookmark item row (ADR-0151): row button, context menu, and
 * agent-legible inline rename form over `mountVanillaButton`/`mountVanillaInput`.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { basename, dirname, stemOf } from "@workspace/ui";
import type { LeafMode } from "@workspace/utils";
import type { BookmarkService } from "../lib/bookmarkService";
import type { BookmarkItem } from "../types";
import { createBookmarkIcon, type BookmarkViewsLike } from "./BookmarkIcon.native";
import { attachBookmarkContextMenu } from "./BookmarkRowContextMenu";

export interface BookmarkRowOptions {
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys?: ReadonlySet<string>;
  activePath?: string | null;
  views?: BookmarkViewsLike | null;
  service: BookmarkService;
}

export interface BookmarkRowHandle {
  readonly element: HTMLElement;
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

function menuIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, className: "shrink-0" });
}

export function createBookmarkItemRowElement(
  item: BookmarkItem,
  options: BookmarkRowOptions,
): BookmarkRowHandle {
  const root = document.createElement("div");
  root.className = "flex flex-col";
  let store = new DisposableStore();
  let isRenaming = false;
  let cancelled = false;
  let renameValue = "";
  let destroyed = false;

  const displayTitle = bookmarkDisplayTitle(item);
  const titleKey = bookmarkTitleKey(item);
  const collides =
    titleKey !== null && (options.collisionKeys?.has(titleKey) ?? false);
  const folderContext = collides ? bookmarkFolderContext(item) : "";
  const typeContext = bookmarkTypeContext(item);
  const isActive =
    (item.type === "file" || item.type === "heading") &&
    Boolean(options.activePath && item.path === options.activePath);

  const startRename = (): void => {
    cancelled = false;
    renameValue = displayTitle;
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
    const form = document.createElement("form");
    form.className = "flex items-center gap-1.5 px-2 py-0.5";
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
    const button = mountVanillaButton({
      type: "button",
      className: `flex h-[26px] w-full items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left justify-start font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] select-none group cursor-pointer${
        isActive ? " bg-[var(--sat-surface-2)] font-medium" : ""
      }`,
      onClick: () => options.onOpen(item),
    });
    const icon = createBookmarkIcon(item, options.views);
    if (icon) button.element.appendChild(icon);
    const label = document.createElement("span");
    label.className = "flex min-w-0 flex-1 items-baseline gap-1";
    const title = document.createElement("span");
    title.className = "min-w-0 truncate";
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
    root.replaceChildren(button.element);
  };

  const render = (): void => {
    if (destroyed) return;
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

  const detachMenu = attachBookmarkContextMenu(
    root,
    menuItems,
    (value) => {
      if (value === "open") options.onOpen(item);
      else if (value === "open-side") options.onOpen(item, { mode: "split" });
      else if (value === "rename") startRename();
      else if (value === "remove") void options.service.removeBookmark(item.id);
    },
  );

  render();

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detachMenu();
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
