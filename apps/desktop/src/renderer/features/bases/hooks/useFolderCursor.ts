import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { stepGridCursor } from "../lib/folderKeyNav";

interface UseFolderCursorOptions {
  orderedPaths: readonly string[];
  columnCount: number;
  containerRef: RefObject<HTMLElement | null>;
  scrollToIndex: (index: number) => void;
  onActivate: (path: string) => void;
  onExtendSelection?: (path: string, fromPath: string) => void;
  onOpenMenu?: (path: string, anchor: HTMLElement) => void;
}

function cardSlotFor(container: HTMLElement | null, path: string): HTMLElement | null {
  if (!container) return null;
  return (
    Array.from(container.querySelectorAll<HTMLElement>("[data-grid-card-key]")).find(
      (element) => element.dataset.gridCardKey === path,
    ) ?? null
  );
}

/**
 * Roving keyboard cursor for a virtualized folder grid or list. Arrow/Home/End/
 * PageUp/PageDown move focus, Shift extends selection, Enter/Space opens, and
 * Shift+F10 (or the Menu key) opens the focused item's context menu.
 */
export function useFolderCursor({
  orderedPaths,
  columnCount,
  containerRef,
  scrollToIndex,
  onActivate,
  onExtendSelection,
  onOpenMenu,
}: UseFolderCursorOptions) {
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const pathsRef = useRef(orderedPaths);
  pathsRef.current = orderedPaths;

  useEffect(() => {
    if (focusedPath !== null && !orderedPaths.includes(focusedPath)) {
      setFocusedPath(null);
    }
  }, [focusedPath, orderedPaths]);

  useEffect(() => {
    if (focusedPath === null) return;
    let frame = 0;
    let raf = 0;
    const focus = () => {
      const slot = cardSlotFor(containerRef.current, focusedPath);
      const surface = slot?.querySelector<HTMLElement>('[data-card-surface="true"]');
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

  const handleFocusCapture = useCallback((event: ReactFocusEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const slot = target.closest("[data-grid-card-key]");
    const path = slot?.getAttribute("data-grid-card-key");
    if (path) setFocusedPath(path);
  }, []);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-card-surface="true"]')) {
        return;
      }

      const paths = pathsRef.current;
      if (paths.length === 0) return;
      const eventPath = target
        .closest("[data-grid-card-key]")
        ?.getAttribute("data-grid-card-key");
      const currentPath = eventPath ?? focusedPath;
      const currentIndex = currentPath === null ? -1 : paths.indexOf(currentPath);
      const activePath =
        currentIndex >= 0 ? paths[currentIndex] : currentPath ?? paths[0];

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onActivate(activePath);
        return;
      }

      const openMenuKey =
        (event.key === "F10" && event.shiftKey) || event.key === "ContextMenu";
      if (openMenuKey) {
        event.preventDefault();
        const slot = cardSlotFor(containerRef.current, activePath);
        const anchor = slot?.querySelector<HTMLElement>('[data-card-surface="true"]') ?? slot;
        if (anchor) onOpenMenu?.(activePath, anchor);
        return;
      }

      const nextIndex = stepGridCursor(
        paths.length,
        columnCount,
        currentIndex >= 0 ? currentIndex : null,
        event.key,
      );
      if (nextIndex === null) return;
      event.preventDefault();
      const nextPath = paths[nextIndex];
      if (!nextPath) return;
      setFocusedPath(nextPath);
      scrollToIndex(nextIndex);
      if (event.shiftKey) onExtendSelection?.(nextPath, activePath);
    },
    [columnCount, containerRef, focusedPath, onActivate, onExtendSelection, onOpenMenu, scrollToIndex],
  );

  const tabIndexFor = useCallback(
    (path: string, index: number) =>
      focusedPath !== null ? (focusedPath === path ? 0 : -1) : index === 0 ? 0 : -1,
    [focusedPath],
  );

  return { focusedPath, setFocusedPath, tabIndexFor, handleFocusCapture, handleKeyDown };
}
