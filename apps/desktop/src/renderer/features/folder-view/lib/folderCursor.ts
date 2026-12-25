import { DisposableStore, signal, type ReadonlySignal } from "@workspace/utils/pure";
import { findVirtualIndexForPath, stepGridCursor } from "./folderKeyNav";

export interface VirtualFolderCursorOptions<T extends { path: string }> {
  /** Sparse mode: indices address the full virtual list via `entryAt`. */
  sparse: () => boolean;
  /** Full virtual count when sparse; ignored in dense mode. */
  virtualTotal: () => number;
  /** Rendered dense paths when not sparse. */
  densePaths: () => readonly string[];
  columnCount: () => number;
  getContainer: () => HTMLElement | null;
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
 * Roving keyboard cursor over the full virtual index space of a folder grid
 * or list. Arrow/Home/End/PageUp/PageDown move by virtual index against the
 * full total, fetching target pages via the visible-range callback; Shift
 * extends selection by virtual range, Enter/Space opens, and Shift+F10 or
 * the Menu key opens the focused item's context menu.
 */
export function createVirtualFolderCursor<T extends { path: string }>(
  options: VirtualFolderCursorOptions<T>,
) {
  const focusedPath = signal<string | null>(null);
  const focusedIndex = signal<number | null>(null);
  const disposables = new DisposableStore();
  let focusRaf: number | null = null;
  let focusFrame = 0;
  let destroyed = false;

  const pathAtIndex = (index: number): string | undefined =>
    options.sparse()
      ? options.entryAt(index)?.path
      : options.densePaths()[index];

  const indexForPath = (path: string): number =>
    options.sparse()
      ? findVirtualIndexForPath(
          options.virtualTotal(),
          options.entryAt,
          path,
        )
      : options.densePaths().indexOf(path);

  const focusCard = (path: string) => {
    if (focusRaf !== null) cancelAnimationFrame(focusRaf);
    focusFrame = 0;
    const tick = () => {
      focusRaf = null;
      if (destroyed) return;
      const slot = cardSlotFor(options.getContainer(), path);
      const surface = slot?.querySelector<HTMLElement>(
        '[data-card-surface="true"]',
      );
      if (surface) {
        surface.focus({ preventScroll: true });
        return;
      }
      if (focusFrame < 3) {
        focusFrame += 1;
        focusRaf = requestAnimationFrame(tick);
      }
    };
    focusRaf = requestAnimationFrame(tick);
  };

  const stopFocusLoop = () => {
    if (focusRaf !== null) cancelAnimationFrame(focusRaf);
    focusRaf = null;
  };
  disposables.add(stopFocusLoop);

  const maybeResolveFocusedPath = (index: number | null) => {
    if (index === null) return;
    const total = options.sparse() ? options.virtualTotal() : options.densePaths().length;
    if (index >= total) {
      focusedIndex.set(null);
      focusedPath.set(null);
      return;
    }
    const path = pathAtIndex(index);
    if (path && path !== focusedPath.peek()) focusedPath.set(path);
  };
  disposables.add(
    focusedIndex.subscribe((index) => maybeResolveFocusedPath(index)),
  );
  disposables.add(
    focusedPath.subscribe((path) => {
      if (path !== null) focusCard(path);
    }),
  );

  const handleFocusCapture = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const slot = target.closest("[data-grid-card-key]");
    const path = slot?.getAttribute("data-grid-card-key");
    if (!path) return;
    const indexAttr = slot?.getAttribute("data-virtual-index");
    const parsed =
      indexAttr === null || indexAttr === undefined
        ? Number.NaN
        : Number.parseInt(indexAttr, 10);
    const index = Number.isFinite(parsed) ? parsed : indexForPath(path);
    focusedPath.set(path);
    if (index >= 0) focusedIndex.set(index);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }
    const target = event.target;
    if (
      !(target instanceof Element) ||
      !target.closest('[data-card-surface="true"]')
    ) {
      return;
    }
    const total = options.sparse()
      ? options.virtualTotal()
      : options.densePaths().length;
    if (total <= 0) return;
    const eventSlot = target.closest("[data-grid-card-key]");
    const eventPath = eventSlot?.getAttribute("data-grid-card-key");
    const currentPath = eventPath ?? focusedPath.peek();
    let currentIndex = focusedIndex.peek() ?? -1;
    if (currentIndex < 0 && currentPath !== null) {
      const attr = eventSlot?.getAttribute("data-virtual-index");
      const parsed =
        attr === null || attr === undefined
          ? Number.NaN
          : Number.parseInt(attr, 10);
      currentIndex = Number.isFinite(parsed)
        ? parsed
        : indexForPath(currentPath);
    }
    const activeIndex = currentIndex >= 0 ? currentIndex : 0;
    const activePath =
      pathAtIndex(activeIndex) ??
      currentPath ??
      pathAtIndex(0);

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (activePath) {
        const entry = options.resolveEntry(activePath, activeIndex);
        if (entry) options.onActivate(entry, activeIndex);
      }
      return;
    }

    const openMenuKey =
      (event.key === "F10" && event.shiftKey) ||
      event.key === "ContextMenu";
    if (openMenuKey) {
      event.preventDefault();
      if (!activePath) return;
      const slot = cardSlotFor(options.getContainer(), activePath);
      const anchor =
        slot?.querySelector<HTMLElement>('[data-card-surface="true"]') ??
        slot;
      if (anchor) {
        const entry = options.resolveEntry(activePath, activeIndex);
        if (entry) options.onOpenMenu?.(entry, activeIndex, anchor);
      }
      return;
    }

    const nextIndex = stepGridCursor(
      total,
      options.columnCount(),
      currentIndex >= 0 ? currentIndex : null,
      event.key,
    );
    if (nextIndex === null) return;
    event.preventDefault();
    void options.onVisibleRangeChange?.(nextIndex, nextIndex);
    focusedIndex.set(nextIndex);
    const nextPath = pathAtIndex(nextIndex);
    if (nextPath) focusedPath.set(nextPath);
    options.scrollToVirtualIndex(nextIndex);
    if (event.shiftKey && currentIndex >= 0) {
      options.onExtendSelection?.(nextIndex, currentIndex);
    }
  };

  const tabIndexFor = (path: string, index: number): number => {
    const focused = focusedPath.peek();
    if (focused !== null) return focused === path ? 0 : -1;
    return index === 0 ? 0 : -1;
  };

  return {
    focusedPath: focusedPath as ReadonlySignal<string | null>,
    focusedIndex: focusedIndex as ReadonlySignal<number | null>,
    tabIndexFor,
    handleFocusCapture,
    handleKeyDown,
    destroy() {
      destroyed = true;
      disposables.dispose();
    },
  };
}
