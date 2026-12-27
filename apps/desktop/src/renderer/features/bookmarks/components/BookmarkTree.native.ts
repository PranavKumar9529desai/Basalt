/**
 * Native bookmark tree (ADR-0151): keyed row reconciliation, recursive
 * groups, one shared context menu, and pointer drag-and-drop reordering.
 */
import type { LeafMode } from "@workspace/utils";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { ReflowPlayer, type ReflowStep } from "@workspace/ui/lib/reflowPlayer";
import type { BookmarkService } from "../lib/bookmarkService";
import type { BookmarksCollapsedStore } from "../lib/collapsedStore";
import type { BookmarkItem } from "../types";
import type { BookmarkViewsLike } from "./BookmarkIcon.native";
import {
  createBookmarkGroupRowElement,
  type GroupRowHandle,
} from "./BookmarkGroupRow.native";
import {
  bookmarkTitleKey,
  createBookmarkItemRowElement,
  type BookmarkRowHandle,
} from "./BookmarkItemRow.native";
import {
  createSharedBookmarkContextMenu,
  type SharedBookmarkContextMenu,
} from "./BookmarkRowContextMenu";
import { createBookmarkTreeDrag } from "./BookmarkTreeDrag.native";


export interface BookmarkTreeOptions {
  items: BookmarkItem[];
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys: ReadonlySet<string>;
  activePath?: string | null;
  views?: BookmarkViewsLike | null;
  service: BookmarkService;
  collapsed: BookmarksCollapsedStore;
  hasPath?: (path: string) => boolean;
}

export interface BookmarkTreeHandle {
  readonly element: HTMLElement;
  update(next: BookmarkTreeOptions): void;
  destroy(): void;
}

function treeStructureSignature(items: readonly BookmarkItem[]): string {
  const parts: string[] = [];
  const visit = (nodes: readonly BookmarkItem[], parentId: string): void => {
    for (const node of nodes) {
      parts.push(`${parentId}/${node.id}`);
      if (node.type === "group") visit(node.items, node.id);
    }
  };
  visit(items, "");
  return parts.join("|");
}

interface TranslateDelta {
  readonly dx: number;
  readonly dy: number;
}

function captureWrapRects(root: HTMLElement): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const el of root.querySelectorAll<HTMLElement>(
    "[data-bookmark-wrap-id]",
  )) {
    const id = el.dataset.bookmarkWrapId;
    if (!id || rects.has(id)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    rects.set(id, rect);
  }
  return rects;
}

function playWrapReflow(
  root: HTMLElement,
  previousRects: ReadonlyMap<string, DOMRect>,
  player: ReflowPlayer,
): void {
  const nextEls = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>(
    "[data-bookmark-wrap-id]",
  )) {
    const id = el.dataset.bookmarkWrapId;
    if (id && !nextEls.has(id)) nextEls.set(id, el);
  }
  if (nextEls.size === 0) return;

  const parentIds = new Map<string, string | null>();
  for (const [id, el] of nextEls) {
    const parentEl = el.parentElement?.closest<HTMLElement>(
      "[data-bookmark-wrap-id]",
    );
    const parentId = parentEl?.dataset.bookmarkWrapId ?? null;
    parentIds.set(id, parentId && nextEls.has(parentId) ? parentId : null);
  }

  const resolved = new Map<string, TranslateDelta>();
  const steps: ReflowStep[] = [];
  const resolve = (id: string): TranslateDelta => {
    const cached = resolved.get(id);
    if (cached) return cached;
    const parentId = parentIds.get(id) ?? null;
    const parentDelta = parentId ? resolve(parentId) : { dx: 0, dy: 0 };
    const el = nextEls.get(id)!;
    const previous = previousRects.get(id);
    let cumulative = parentDelta;
    if (previous) {
      const next = el.getBoundingClientRect();
      const totalDx = previous.left - next.left;
      const totalDy = previous.top - next.top;
      const ownDx = totalDx - parentDelta.dx;
      const ownDy = totalDy - parentDelta.dy;
      if (Math.abs(ownDx) >= 0.5 || Math.abs(ownDy) >= 0.5) {
        steps.push({
          element: el,
          dx: ownDx,
          dy: ownDy,
          independentTranslate: true,
        });
        cumulative = {
          dx: parentDelta.dx + ownDx,
          dy: parentDelta.dy + ownDy,
        };
      }
    }
    resolved.set(id, cumulative);
    return cumulative;
  };
  for (const id of nextEls.keys()) resolve(id);
  if (steps.length > 0) player.play(steps);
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

function reconcileNodes(
  items: readonly BookmarkItem[],
  container: HTMLElement,
  childMap: Map<string, BookmarkRowHandle>,
  options: BookmarkTreeOptions,
  contextMenu: SharedBookmarkContextMenu,
  parentGroupId: string | null,
): void {
  const seen = new Set<string>();
  const ordered: HTMLElement[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    seen.add(item.id);
    const existing = childMap.get(item.id);
    const rowOpts = {
      onOpen: options.onOpen,
      collisionKeys: options.collisionKeys,
      activePath: options.activePath,
      views: options.views,
      service: options.service,
      hasPath: options.hasPath,
      contextMenu,
      parentGroupId,
      index: i,
      siblingCount: items.length,
    };
    let handle = existing;
    if (!handle) {
      handle =
        item.type === "group"
          ? createBookmarkGroupRowElement(
              item,
              {
                options,
                contextMenu,
                parentGroupId,
                index: i,
                siblingCount: items.length,
              },
              reconcileNodes,
            )
          : createBookmarkItemRowElement(item, rowOpts);
      childMap.set(item.id, handle);
    } else if (item.type === "group") {
      (handle as GroupRowHandle).updateGroup(item, {
        options,
        contextMenu,
        parentGroupId,
        index: i,
        siblingCount: items.length,
      });
    } else {
      handle.update(item, rowOpts);
    }
    ordered.push(handle.element);
  }

  for (const [id, handle] of childMap) {
    if (seen.has(id)) continue;
    childMap.delete(id);
    handle.destroy();
  }

  let cursor: ChildNode | null = container.firstChild;
  for (const el of ordered) {
    if (el === cursor) {
      cursor = cursor.nextSibling;
    } else {
      container.insertBefore(el, cursor);
    }
  }
}

export function mountBookmarkTree(
  containerEl: HTMLElement,
  initialOptions: BookmarkTreeOptions,
): BookmarkTreeHandle {
  const element = document.createElement("div");
  element.dataset.bookmarkTree = "true";
  element.className = "flex flex-col gap-px";
  containerEl.appendChild(element);

  const contextMenu = createSharedBookmarkContextMenu();
  const childMap = new Map<string, BookmarkRowHandle>();
  const reflow = new ReflowPlayer(prefersReducedMotion());
  let options = initialOptions;
  let structureSig = treeStructureSignature(initialOptions.items);
  let destroyed = false;

  const drag = createBookmarkTreeDrag(element, {
    onMove: (id, parentGroupId, index) => {
      void options.service.moveBookmark(id, parentGroupId, index);
    },
  });

  const render = (): void => {
    if (destroyed) return;
    const nextStructureSig = treeStructureSignature(options.items);
    const structureChanged = nextStructureSig !== structureSig;
    structureSig = nextStructureSig;
    const reducedMotion = prefersReducedMotion();
    reflow.setReducedMotion(reducedMotion);
    let previousRects: Map<string, DOMRect> | null = null;
    if (structureChanged && !reducedMotion) {
      reflow.cancel();
      previousRects = captureWrapRects(element);
    }
    reconcileNodes(
      options.items,
      element,
      childMap,
      options,
      contextMenu,
      null,
    );
    if (previousRects) playWrapReflow(element, previousRects, reflow);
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
      drag.destroy();
      reflow.dispose();
      for (const handle of childMap.values()) handle.destroy();
      childMap.clear();
      contextMenu.destroy();
      element.remove();
    },
  };
}
