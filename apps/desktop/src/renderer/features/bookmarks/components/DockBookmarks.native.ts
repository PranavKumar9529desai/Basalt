/**
 * Native imperative Bookmarks dock view (ADR-0149 / ADR-0151).
 * Pulls the vault-scoped bookmark snapshot through the bookmark service,
 * listens to app/view-service invalidations, and renders the native tree.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { LeafMode } from "@workspace/utils";
import type { BasaltView, ViewMountContext, ViewServices } from "@workspace/app-api";
import type { BookmarksPresentation } from "../runtime";
import type { BookmarkItem, BookmarksAppLike } from "../types";
import {
  collectCollisionTitles,
  mountBookmarkTree,
  type BookmarkTreeHandle,
} from "./BookmarkTree.native";

export interface DockBookmarksProps {
  bookmarks: BookmarksPresentation;
  onOpenNote: (
    path: string,
    options?: { line?: number; subpath?: string; mode?: LeafMode },
  ) => void;
  onOpenSearch?: (query: string) => void;
  onRevealFolder?: (path: string) => void;
  activePath?: string | null;
  app?: BookmarksAppLike;
  views?: import("./BookmarkIcon.native").BookmarkViewsLike | null;
  hasPath?: (path: string) => boolean;
}

export interface DockBookmarksHandle {
  readonly element: HTMLElement;
  update(next: DockBookmarksProps): void;
  destroy(): void;
}

const TOOLBAR_BUTTON_CLASS =
  "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors";

export function mountDockBookmarks(
  containerEl: HTMLElement,
  initialProps: DockBookmarksProps,
): DockBookmarksHandle {
  let props: DockBookmarksProps = { ...initialProps };
  const service = () => props.bookmarks.service;
  const collapsed = () => props.bookmarks.collapsed;
  let disposed = false;
  let tree: BookmarkTreeHandle | null = null;
  let controlsStore = new DisposableStore();
  let appUnsubscribers: Array<() => void> = [];
  let unsubscribeBookmarks: (() => void) | null = null;
  let unsubscribeCollapsed: (() => void) | null = null;

  const root = document.createElement("div");
  root.className =
    "flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]";
  const header = document.createElement("div");
  header.className =
    "flex h-8 shrink-0 items-center justify-between gap-2 px-2 pt-1 text-[var(--sat-text-muted)]";
  const headerTitle = document.createElement("span");
  headerTitle.className =
    "sat-type-compact font-medium text-[var(--sat-text-secondary)]";
  headerTitle.textContent = "Bookmarks";
  const controlsHost = document.createElement("div");
  controlsHost.className = "flex shrink-0 items-center gap-0.5";
  header.append(headerTitle, controlsHost);
  const body = document.createElement("div");
  body.className =
    "flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1.5 pb-2 basalt-slim-scroll";
  root.append(header, body);

  const emptyEl = document.createElement("div");
  emptyEl.className =
    "flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]";
  const emptyIcon = createIconSvg("bookmark", {
    size: 24,
    className: "mb-2 opacity-40 text-[var(--sat-text-muted)]",
  });
  if (emptyIcon) emptyEl.appendChild(emptyIcon);
  const emptyTitle = document.createElement("p");
  emptyTitle.className =
    "font-medium text-[var(--sat-text-primary)] mb-1";
  emptyTitle.textContent = "No bookmarks";
  const emptyDetail = document.createElement("p");
  emptyDetail.className = "max-w-44 sat-type-label leading-relaxed";
  emptyDetail.textContent =
    "Bookmark notes, searches, and headings for quick access.";
  emptyEl.append(emptyTitle, emptyDetail);

  const pull = (): void => {
    void service().load();
  };

  const handleOpenItem = (
    item: BookmarkItem,
    options?: { mode?: LeafMode },
  ): void => {
    if (item.type === "file") {
      props.onOpenNote(item.path, { mode: options?.mode });
    } else if (item.type === "heading") {
      props.onOpenNote(item.path, {
        mode: options?.mode,
        subpath: item.subpath,
      });
    } else if (item.type === "search") {
      if (props.onOpenSearch) props.onOpenSearch(item.query);
    } else if (item.type === "folder") {
      if (props.onRevealFolder) props.onRevealFolder(item.path);
    }
  };

  const computeAllCollapsed = (groupIds: readonly string[]): boolean => {
    if (groupIds.length === 0) return false;
    const collapsedGroups = collapsed().getState().collapsedGroups;
    return groupIds.every((id) => Boolean(collapsedGroups[id]));
  };

  const toggleCollapseAll = (): void => {
    if (disposed) return;
    const groupIds = service().getAllGroupIds(service().getSnapshot());
    if (computeAllCollapsed(groupIds)) {
      collapsed().getState().expandAllGroups();
    } else {
      collapsed().getState().collapseAllGroups(groupIds);
    }
  };

  const renderControls = (hasGroups: boolean, allCollapsed: boolean): void => {
    controlsStore.dispose();
    controlsStore = new DisposableStore();
    controlsHost.replaceChildren();

    const newGroup = mountVanillaButton({
      type: "button",
      ariaLabel: "New bookmark group",
      className: TOOLBAR_BUTTON_CLASS,
      onClick: () => {
        if (!disposed) void service().createGroup("New Group");
      },
    });
    const folderPlus = createIconSvg("folder-plus", { size: 14 });
    if (folderPlus) newGroup.element.appendChild(folderPlus);
    controlsStore.add(() => newGroup.destroy());
    const newGroupTip = mountVanillaTooltip({
      triggerEl: newGroup.element,
      text: "New bookmark group",
      side: "bottom",
      sideOffset: 4,
    });
    controlsStore.add(() => newGroupTip.destroy());
    controlsHost.appendChild(newGroup.element);

    if (hasGroups) {
      const collapseLabel = allCollapsed
        ? "Expand all groups"
        : "Collapse all groups";
      const collapse = mountVanillaButton({
        type: "button",
        ariaLabel: collapseLabel,
        className: TOOLBAR_BUTTON_CLASS,
        onClick: toggleCollapseAll,
      });
      const foldIcon = createIconSvg(allCollapsed ? "fold-down" : "fold", {
        size: 14,
      });
      if (foldIcon) collapse.element.appendChild(foldIcon);
      controlsStore.add(() => collapse.destroy());
      const collapseTip = mountVanillaTooltip({
        triggerEl: collapse.element,
        text: collapseLabel,
        side: "bottom",
        sideOffset: 4,
      });
      controlsStore.add(() => collapseTip.destroy());
      controlsHost.appendChild(collapse.element);
    }
  };

  const render = (): void => {
    if (disposed) return;
    const items = service().getSnapshot();
    const groupIds = service().getAllGroupIds(items);
    const hasGroups = groupIds.length > 0;
    const allCollapsed = computeAllCollapsed(groupIds);
    const collisionKeys = collectCollisionTitles(items);

    renderControls(hasGroups, allCollapsed);

    if (items.length === 0) {
      if (tree) {
        tree.destroy();
        tree = null;
      }
      if (body.firstChild !== emptyEl) body.replaceChildren(emptyEl);
      return;
    }
    const treeOptions = {
      items,
      onOpen: handleOpenItem,
      collisionKeys,
      activePath: props.activePath,
      views: props.views,
      service: props.bookmarks.service,
      collapsed: props.bookmarks.collapsed,
      hasPath: props.hasPath,
    };
    if (!tree) {
      body.replaceChildren();
      tree = mountBookmarkTree(body, treeOptions);
    } else {
      tree.update(treeOptions);
    }
  };

  const bindAppEvents = (): void => {
    for (const off of appUnsubscribers) off();
    appUnsubscribers = [];
    const app = props.app;
    if (!app) return;
    appUnsubscribers.push(
      app.events.on("vault:reset", () => {
        if (disposed) return;
        props.bookmarks.reset();
        render();
        pull();
      }),
      app.events.on("bookmarks:changed", () => {
        if (!disposed) pull();
      }),
    );
    if (typeof app.events.on === "function") {
      const offStructure = app.events.on("vault:structure-changed", () => {
        if (!disposed) render();
      });
      if (offStructure) appUnsubscribers.push(offStructure);
      const offIndexed = app.events.on("vault:indexing-complete", () => {
        if (!disposed) render();
      });
      if (offIndexed) appUnsubscribers.push(offIndexed);
    }
  };

  const start = (): void => {
    unsubscribeBookmarks = service().subscribe(() => render());
    unsubscribeCollapsed = collapsed().subscribe(() => render());
    bindAppEvents();
    pull();
    render();
  };

  containerEl.appendChild(root);
  start();

  return {
    element: root,
    update(next) {
      if (disposed) return;
      const appChanged = next.app !== props.app;
      props = { ...next };
      if (appChanged) {
        bindAppEvents();
        pull();
      }
      render();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      for (const off of appUnsubscribers) off();
      appUnsubscribers = [];
      unsubscribeBookmarks?.();
      unsubscribeBookmarks = null;
      unsubscribeCollapsed?.();
      unsubscribeCollapsed = null;
      controlsStore.dispose();
      if (tree) {
        tree.destroy();
        tree = null;
      }
      root.remove();
    },
  };
}

export interface CreateBookmarksBasaltViewOptions {
  readonly services: ViewServices;
  readonly bookmarks: BookmarksPresentation;
  readonly onOpenSearch?: (query: string) => void;
  readonly hasPath?: (path: string) => boolean;
}

/** Native `BasaltView` for the left-dock Bookmarks section. */
export function createBookmarksBasaltView(
  options: CreateBookmarksBasaltViewOptions,
): BasaltView {
  let handle: DockBookmarksHandle | null = null;
  let unsubscribeActive: (() => void) | null = null;
  return {
    type: "bookmarks",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const services = options.services;
      const makeProps = (): DockBookmarksProps => ({
        bookmarks: options.bookmarks,
        app: ctx.app as unknown as BookmarksAppLike,
        activePath: services.getActiveNote?.()?.path ?? null,
        views: services.views,
        onOpenNote: (path, opts) => {
          void services.openNote(path, opts);
        },
        onRevealFolder: (path) => services.revealFolder(path),
        onOpenSearch: options.onOpenSearch,
        hasPath: options.hasPath,
      });
      handle = mountDockBookmarks(containerEl, makeProps());
      if (services.onActiveNoteChanged) {
        unsubscribeActive = services.onActiveNoteChanged(() => {
          handle?.update(makeProps());
        });
        ctx.disposables.add(() => {
          unsubscribeActive?.();
          unsubscribeActive = null;
        });
      }
    },
    dispose(): void {
      unsubscribeActive?.();
      unsubscribeActive = null;
      handle?.destroy();
      handle = null;
    },
  };
}
