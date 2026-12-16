import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { findVirtualIndexForPath, stepGridCursor } from "../lib/folderKeyNav";

interface UseFolderCursorOptions {
  /** Full virtual count (`totalCount`), not the loaded subset. */
  totalCount: number;
  columnCount: number;
  containerRef: RefObject<HTMLElement | null>;
  /** Entry path at a virtual index, or `undefined` while that page is unloaded. */
  pathAtIndex: (index: number) => string | undefined;
  /** Fallback virtual-index lookup by path for focus events without an index. */
  indexForPath?: (path: string) => number;
  /** Fetch the page covering a keyboard target before it is scrolled to. */
  ensureIndex?: (index: number) => void | Promise<unknown>;
  scrollToIndex: (index: number) => void;
  onActivate: (path: string, index: number) => void;
  onExtendSelection?: (targetIndex: number, anchorIndex: number) => void;
  onOpenMenu?: (path: string, index: number, anchor: HTMLElement) => void;
}

function cardSlotFor(
  container: HTMLElement | null,
  path: string,
): HTMLElement | null {
  if (!container) return null;
  return (
    Array.from(
      container.querySelectorAll<HTMLElement>("[data-grid-card-key]"),
    ).find((element) => element.dataset.gridCardKey === path) ?? null
  );
}

/**
 * Roving keyboard cursor over the full virtual index space of a folder
 * grid or list. Arrow/Home/End/PageUp/PageDown move by virtual index
 * against `totalCount`, fetching the target page via `ensureIndex` so
 * navigation crosses from loaded into unloaded ranges; Shift extends the
 * selection by virtual range, Enter/Space opens, and Shift+F10 (or the
 * Menu key) opens the focused item's context menu.
 */
export function useFolderCursor({
  totalCount,
  columnCount,
  containerRef,
  pathAtIndex,
  indexForPath,
  ensureIndex,
  scrollToIndex,
  onActivate,
  onExtendSelection,
  onOpenMenu,
}: UseFolderCursorOptions) {
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const focusedIndexRef = useRef<number | null>(null);
  focusedIndexRef.current = focusedIndex;
  const focusedPathRef = useRef<string | null>(null);
  focusedPathRef.current = focusedPath;
  const pathAtIndexRef = useRef(pathAtIndex);
  pathAtIndexRef.current = pathAtIndex;
  const totalCountRef = useRef(totalCount);
  totalCountRef.current = totalCount;

  // The cursor sits at a virtual index even while its page is in flight;
  // once the fetch lands, the path at that index becomes the focused path.
  useEffect(() => {
    if (focusedIndex === null) return;
    if (focusedIndex >= totalCount) {
      setFocusedIndex(null);
      setFocusedPath(null);
      return;
    }
    const path = pathAtIndexRef.current(focusedIndex);
    if (path && path !== focusedPathRef.current) {
      setFocusedPath(path);
    }
  }, [focusedIndex, focusedPath, pathAtIndex, totalCount]);

  useEffect(() => {
    if (focusedPath === null) return;
    let frame = 0;
    let raf = 0;
    const focus = () => {
      const slot = cardSlotFor(containerRef.current, focusedPath);
      const surface = slot?.querySelector<HTMLElement>(
        '[data-card-surface="true"]',
      );
      if (surface) {
        surface.focus({ preventScroll: true });
        return;
      }
      if (frame < 3) {
        frame += 1;
        raf = requestAnimationFrame(focus);
      }
    };
    raf = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(raf);
  }, [containerRef, focusedPath]);

  const handleFocusCapture = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const slot = target.closest("[data-grid-card-key]");
      const path = slot?.getAttribute("data-grid-card-key");
      if (!path) return;
      const indexAttr = slot?.getAttribute("data-virtual-index");
      const parsed = indexAttr ? Number.parseInt(indexAttr, 10) : Number.NaN;
      const index = Number.isFinite(parsed)
        ? parsed
        : (indexForPath?.(path) ?? -1);
      setFocusedPath(path);
      if (index >= 0) setFocusedIndex(index);
    },
    [indexForPath],
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const target = event.target;
      if (
        !(target instanceof Element) ||
        !target.closest('[data-card-surface="true"]')
      ) {
        return;
      }

      const total = totalCountRef.current;
      if (total <= 0) return;
      const eventPath = target
        .closest("[data-grid-card-key]")
        ?.getAttribute("data-grid-card-key");
      const currentPath = eventPath ?? focusedPathRef.current;
      let currentIndex = focusedIndexRef.current ?? -1;
      if (currentIndex < 0 && currentPath !== null) {
        const attr = target
          .closest("[data-grid-card-key]")
          ?.getAttribute("data-virtual-index");
        const parsed =
          attr === null || attr === undefined
            ? Number.NaN
            : Number.parseInt(attr, 10);
        currentIndex = Number.isFinite(parsed)
          ? parsed
          : (indexForPath?.(currentPath) ?? -1);
      }
      const activeIndex = currentIndex >= 0 ? currentIndex : 0;
      const activePath =
        pathAtIndexRef.current(activeIndex) ??
        currentPath ??
        pathAtIndexRef.current(0);

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (activePath) onActivate(activePath, activeIndex);
        return;
      }

      const openMenuKey =
        (event.key === "F10" && event.shiftKey) || event.key === "ContextMenu";
      if (openMenuKey) {
        event.preventDefault();
        if (!activePath) return;
        const slot = cardSlotFor(containerRef.current, activePath);
        const anchor =
          slot?.querySelector<HTMLElement>('[data-card-surface="true"]') ??
          slot;
        if (anchor) onOpenMenu?.(activePath, activeIndex, anchor);
        return;
      }

      const nextIndex = stepGridCursor(
        total,
        columnCount,
        currentIndex >= 0 ? currentIndex : null,
        event.key,
      );
      if (nextIndex === null) return;
      event.preventDefault();
      void ensureIndex?.(nextIndex);
      setFocusedIndex(nextIndex);
      const nextPath = pathAtIndexRef.current(nextIndex);
      if (nextPath) setFocusedPath(nextPath);
      scrollToIndex(nextIndex);
      if (event.shiftKey && currentIndex >= 0) {
        onExtendSelection?.(nextIndex, currentIndex);
      }
    },
    [
      columnCount,
      containerRef,
      ensureIndex,
      indexForPath,
      onActivate,
      onExtendSelection,
      onOpenMenu,
      scrollToIndex,
    ],
  );

  const tabIndexFor = useCallback(
    (path: string, index: number) =>
      focusedPath !== null
        ? focusedPath === path
          ? 0
          : -1
        : index === 0
          ? 0
          : -1,
    [focusedPath],
  );

  return {
    focusedPath,
    focusedIndex,
    setFocusedPath,
    setFocusedIndex,
    tabIndexFor,
    handleFocusCapture,
    handleKeyDown,
  };
}

export interface UseVirtualFolderCursorOptions<T extends { path: string }> {
  /** Sparse mode: indices address the full virtual list via `entryAt`. */
  sparse: boolean;
  /** Full virtual count when sparse; ignored in dense mode. */
  virtualTotal: number;
  /** Rendered dense paths when not sparse. */
  densePaths: readonly string[];
  columnCount: number;
  containerRef: RefObject<HTMLElement | null>;
  entryAt: (index: number) => T | undefined;
  scrollToVirtualIndex: (index: number) => void;
  resolveEntry: (path: string, index: number) => T | undefined;
  onActivate: (entry: T, index: number) => void;
  onExtendSelection?: (targetIndex: number, anchorIndex: number) => void;
  onOpenMenu?: (entry: T, index: number, anchor: HTMLElement) => void;
  onVisibleRangeChange?: (
    start: number,
    end: number,
  ) => void | Promise<unknown>;
}

/**
 * Virtual-index cursor wiring shared by the cards and list bodies: in
 * sparse mode every index addresses the `totalCount` space through the
 * sparse window (fetching targets as the cursor moves); in dense mode it
 * addresses the rendered dense order. All forwarded callbacks are
 * ref-stabilized so the inner cursor's handlers keep stable identities.
 */
export function useVirtualFolderCursor<T extends { path: string }>({
  sparse,
  virtualTotal,
  densePaths,
  columnCount,
  containerRef,
  entryAt,
  scrollToVirtualIndex,
  resolveEntry,
  onActivate,
  onExtendSelection,
  onOpenMenu,
  onVisibleRangeChange,
}: UseVirtualFolderCursorOptions<T>) {
  const sparseRef = useRef(sparse);
  sparseRef.current = sparse;
  const entryAtRef = useRef(entryAt);
  entryAtRef.current = entryAt;
  const densePathsRef = useRef(densePaths);
  densePathsRef.current = densePaths;
  const virtualTotalRef = useRef(virtualTotal);
  virtualTotalRef.current = virtualTotal;
  const visibleRef = useRef(onVisibleRangeChange);
  visibleRef.current = onVisibleRangeChange;
  const resolveRef = useRef(resolveEntry);
  resolveRef.current = resolveEntry;
  const activateRef = useRef(onActivate);
  activateRef.current = onActivate;
  const menuRef = useRef(onOpenMenu);
  menuRef.current = onOpenMenu;
  const extendRef = useRef(onExtendSelection);
  extendRef.current = onExtendSelection;
  const scrollRef = useRef(scrollToVirtualIndex);
  scrollRef.current = scrollToVirtualIndex;

  const pathAtIndex = useCallback(
    (index: number): string | undefined =>
      sparseRef.current
        ? entryAtRef.current(index)?.path
        : densePathsRef.current[index],
    [],
  );
  const indexForPath = useCallback(
    (path: string): number =>
      sparseRef.current
        ? findVirtualIndexForPath(
            virtualTotalRef.current,
            entryAtRef.current,
            path,
          )
        : densePathsRef.current.indexOf(path),
    [],
  );
  const ensureIndex = useCallback(
    (index: number) => visibleRef.current?.(index, index),
    [],
  );
  const handleActivate = useCallback((path: string, index: number) => {
    const entry = resolveRef.current(path, index);
    if (entry) activateRef.current(entry, index);
  }, []);
  const handleOpenMenu = useCallback(
    (path: string, index: number, anchor: HTMLElement) => {
      const entry = resolveRef.current(path, index);
      if (entry) menuRef.current?.(entry, index, anchor);
    },
    [],
  );
  const handleExtend = useCallback(
    (targetIndex: number, anchorIndex: number) => {
      extendRef.current?.(targetIndex, anchorIndex);
    },
    [],
  );
  const handleScroll = useCallback((index: number) => {
    scrollRef.current(index);
  }, []);

  return useFolderCursor({
    totalCount: sparse ? virtualTotal : densePaths.length,
    columnCount,
    containerRef,
    pathAtIndex,
    indexForPath,
    ensureIndex,
    scrollToIndex: handleScroll,
    onActivate: handleActivate,
    onExtendSelection: handleExtend,
    onOpenMenu: handleOpenMenu,
  });
}
