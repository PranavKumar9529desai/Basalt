import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

export const GRID_FLIP_TRANSITION =
  "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";

const DRAG_THRESHOLD_PX = 6;

interface CardPosition {
  left: number;
  top: number;
}

/** Configuration for {@link useGridFlip}. */
export interface UseGridFlipOptions {
  containerRef: RefObject<HTMLElement | null>;
  keys?: readonly string[];
  orderKey?: string;
  disabled?: boolean;
}

/** Minimal item shape required by {@link useGridCardDrag}. */
export interface GridDragItem {
  path: string;
  is_folder?: boolean;
}

/** Snapshot of an active pointer drag over the card grid. */
export interface ActiveGridDrag {
  sourcePath: string;
  isFolder: boolean;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  dropTargetPath: string | null;
  liveOrder: string[];
}

interface PendingDragSession extends Omit<ActiveGridDrag, "currentX" | "currentY"> {
  startX: number;
  startY: number;
  active: boolean;
}

/** Options for {@link useGridCardDrag}. */
export interface UseGridCardDragOptions<T extends GridDragItem> {
  items: readonly T[];
  gridContainerRef: RefObject<HTMLElement | null>;
  fallbackWidth: number;
  fallbackHeight: number;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Parse the current CSS 2D translation (in px) from a computed transform string. */
export function parseTransformTranslate(transform: string): { tx: number; ty: number } {
  if (!transform || transform === "none") return { tx: 0, ty: 0 };
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(transform);
  if (!match) return { tx: 0, ty: 0 };
  const parts = match[2].split(",").map((value) => Number.parseFloat(value.trim()));
  const [xi, yi] = match[1] === "matrix" ? [4, 5] : [12, 13];
  const tx = parts[xi];
  const ty = parts[yi];
  return Number.isFinite(tx) && Number.isFinite(ty) ? { tx, ty } : { tx: 0, ty: 0 };
}

function clearFlipStyles(elements: Iterable<HTMLElement>): void {
  for (const el of elements) {
    el.style.transition = "";
    el.style.transform = "";
  }
}

function resetFlipTransform(el: HTMLElement): void {
  el.style.transition = "none";
  el.style.transform = "";
}

function applyInvertedTransform(el: HTMLElement, dx: number, dy: number): void {
  el.style.transition = "none";
  el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
}

function playFlipTransition(el: HTMLElement): void {
  el.style.transition = GRID_FLIP_TRANSITION;
  el.style.transform = "";
}

function swallowClickAfterDrag(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

function isCardControlTarget(target: EventTarget | null, cardRoot: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  let el: Element | null = target;
  while (el && el !== cardRoot) {
    if (el.matches("input, textarea, select, a, [contenteditable='true'], [data-no-card-drag]")) {
      return true;
    }
    if (el.tagName === "BUTTON" || el.getAttribute("role") === "button") {
      // The card's primary open trigger is the first child of `[data-note-card]`
      // or `[data-folder-card]`; sibling/nested buttons are action controls.
      const parent = el.parentElement;
      const isCardPrimaryButton =
        parent !== null &&
        (parent.hasAttribute("data-note-card") || parent.hasAttribute("data-folder-card")) &&
        parent.firstElementChild === el;
      if (!isCardPrimaryButton) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function hitTestGridCard(
  container: HTMLElement | null,
  sourcePath: string,
  clientX: number,
  clientY: number,
  eventTarget: EventTarget | null,
): string | null {
  if (!container) return null;

  for (const card of container.querySelectorAll<HTMLElement>("[data-grid-card-key]")) {
    const key = card.dataset.gridCardKey;
    if (!key || key === sourcePath) continue;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    // Subtract active FLIP transforms so hit-testing tracks settled slots.
    const { tx, ty } = parseTransformTranslate(window.getComputedStyle(card).transform);
    if (
      clientX >= rect.left - tx &&
      clientX <= rect.right - tx &&
      clientY >= rect.top - ty &&
      clientY <= rect.bottom - ty
    ) {
      return key;
    }
  }

  if (eventTarget instanceof Element) {
    const targetKey = eventTarget.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey;
    if (targetKey && targetKey !== sourcePath) return targetKey;
  }

  const pointKey =
    typeof document.elementFromPoint === "function"
      ? document
          .elementFromPoint(clientX, clientY)
          ?.closest<HTMLElement>("[data-grid-card-key]")?.dataset.gridCardKey
      : undefined;
  return pointKey && pointKey !== sourcePath ? pointKey : null;
}

function reorderPaths(paths: readonly string[], sourcePath: string, targetPath: string): string[] {
  const fromIndex = paths.indexOf(sourcePath);
  const toIndex = paths.indexOf(targetPath);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return paths as string[];
  const next = paths.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function samePathOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((path, index) => path === b[index]);
}

/**
 * Animates `[data-grid-card-key]` elements inside `containerRef` in 2D using
 * FLIP whenever `orderKey` (or `keys`) changes, skipping cleanly when
 * `prefers-reduced-motion: reduce` is active.
 */
export function useGridFlip({
  containerRef,
  keys,
  orderKey,
  disabled = false,
}: UseGridFlipOptions): void {
  const prevRectsRef = useRef<Map<string, CardPosition>>(new Map());
  const activeElementsRef = useRef<Set<HTMLElement>>(new Set());
  const transitionHandlersRef = useRef<Map<HTMLElement, (event: TransitionEvent) => void>>(
    new Map(),
  );
  const pendingRafRef = useRef<number | null>(null);
  const serializedOrder = orderKey ?? (keys ? keys.join("\u0000") : "");

  useEffect(() => {
    const activeElements = activeElementsRef.current;
    const transitionHandlers = transitionHandlersRef.current;
    return () => {
      if (pendingRafRef.current !== null) {
        cancelAnimationFrame(pendingRafRef.current);
        pendingRafRef.current = null;
      }
      for (const [el, handler] of transitionHandlers) el.removeEventListener("transitionend", handler);
      transitionHandlers.clear();
      clearFlipStyles(activeElements);
      activeElements.clear();
    };
  }, []);

  useLayoutEffect(() => {
    if (pendingRafRef.current !== null) {
      cancelAnimationFrame(pendingRafRef.current);
      pendingRafRef.current = null;
    }
    for (const [el, handler] of transitionHandlersRef.current) {
      el.removeEventListener("transitionend", handler);
    }
    transitionHandlersRef.current.clear();

    const container = containerRef.current;
    if (!container || disabled || prefersReducedMotion()) {
      clearFlipStyles(activeElementsRef.current);
      activeElementsRef.current.clear();
      prevRectsRef.current.clear();
      return;
    }

    const elements = Array.from(container.querySelectorAll<HTMLElement>("[data-grid-card-key]"));

    // Capture any in-flight CSS transition offset before clearing transforms so
    // rapid reorders continue smoothly from each card's current visual position.
    const inFlightOffsets = new Map<HTMLElement, { tx: number; ty: number }>();
    for (const el of activeElementsRef.current) {
      if (el.isConnected) {
        inFlightOffsets.set(el, parseTransformTranslate(window.getComputedStyle(el).transform));
      }
      resetFlipTransform(el);
    }
    activeElementsRef.current.clear();

    const containerRect = container.getBoundingClientRect();
    const { scrollLeft, scrollTop } = container;
    const nextRects = new Map<string, CardPosition>();
    const animated: HTMLElement[] = [];

    for (const el of elements) {
      const key = el.dataset.gridCardKey;
      if (!key) continue;

      const rect = el.getBoundingClientRect();
      const relLeft = rect.left - containerRect.left + scrollLeft;
      const relTop = rect.top - containerRect.top + scrollTop;
      nextRects.set(key, { left: relLeft, top: relTop });
      if (el.dataset.draggingCard === "true") continue;

      const prev = prevRectsRef.current.get(key);
      if (!prev) continue;
      const inFlight = inFlightOffsets.get(el);
      const dx = prev.left + (inFlight?.tx ?? 0) - relLeft;
      const dy = prev.top + (inFlight?.ty ?? 0) - relTop;

      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        applyInvertedTransform(el, dx, dy);
        activeElementsRef.current.add(el);
        animated.push(el);
      }
    }

    prevRectsRef.current = nextRects;
    if (animated.length === 0) return;

    pendingRafRef.current = requestAnimationFrame(() => {
      pendingRafRef.current = null;
      // Flush inverted transforms before enabling the transition.
      void container.offsetHeight;
      for (const el of animated) {
        playFlipTransition(el);
        const onTransitionEnd = (event: TransitionEvent) => {
          if (event.target !== el || event.propertyName !== "transform") return;
          el.removeEventListener("transitionend", onTransitionEnd);
          transitionHandlersRef.current.delete(el);
          activeElementsRef.current.delete(el);
          clearFlipStyles([el]);
        };
        el.addEventListener("transitionend", onTransitionEnd);
        transitionHandlersRef.current.set(el, onTransitionEnd);
      }
    });
  }, [containerRef, serializedOrder, disabled]);
}

/**
 * Thresholded pointer drag-to-reorder and magnetic folder-drop state for a
 * virtualized card grid.
 */
export function useGridCardDrag<T extends GridDragItem>({
  items,
  gridContainerRef,
  fallbackWidth,
  fallbackHeight,
  onReorder,
  onMoveToFolder,
}: UseGridCardDragOptions<T>) {
  const [dragState, setDragState] = useState<ActiveGridDrag | null>(null);
  const [overrideOrder, setOverrideOrder] = useState<{ baseKey: string; paths: string[] } | null>(
    null,
  );
  const sessionCleanupRef = useRef<(() => void) | null>(null);
  const clickSwallowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onMoveToFolderRef = useRef(onMoveToFolder);
  onMoveToFolderRef.current = onMoveToFolder;

  useEffect(() => {
    return () => {
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
      if (clickSwallowTimerRef.current !== null) {
        clearTimeout(clickSwallowTimerRef.current);
        clickSwallowTimerRef.current = null;
      }
      window.removeEventListener("click", swallowClickAfterDrag, true);
    };
  }, []);

  const itemsByPath = useMemo(() => new Map(items.map((item) => [item.path, item])), [items]);
  const itemsByPathRef = useRef(itemsByPath);
  itemsByPathRef.current = itemsByPath;

  const itemsPropKey = useMemo(() => items.map((item) => item.path).join("\u0000"), [items]);
  const effectiveCommittedOrder =
    overrideOrder !== null && overrideOrder.baseKey === itemsPropKey ? overrideOrder.paths : null;

  const orderedItems = useMemo(() => {
    const activeOrder = dragState?.liveOrder ?? effectiveCommittedOrder;
    if (!activeOrder) return items;
    const seen = new Set<string>();
    const next: T[] = [];
    for (const path of activeOrder) {
      const item = itemsByPath.get(path);
      if (item && !seen.has(path)) {
        seen.add(path);
        next.push(item);
      }
    }
    for (const item of items) {
      if (!seen.has(item.path)) next.push(item);
    }
    return next;
  }, [dragState?.liveOrder, effectiveCommittedOrder, items, itemsByPath]);

  const orderedPathsRef = useRef<string[]>([]);
  orderedPathsRef.current = orderedItems.map((item) => item.path);

  const handleCardPointerDown = useCallback(
    (item: T, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || isCardControlTarget(event.target, event.currentTarget)) return;

      sessionCleanupRef.current?.();
      const cardRect = event.currentTarget.getBoundingClientRect();
      const hasCardRect = cardRect.width > 0 && cardRect.height > 0;
      const baseOrder = orderedPathsRef.current.slice();
      const session: PendingDragSession = {
        sourcePath: item.path,
        isFolder: Boolean(item.is_folder),
        startX: event.clientX,
        startY: event.clientY,
        offsetX: hasCardRect ? event.clientX - cardRect.left : event.clientX,
        offsetY: hasCardRect ? event.clientY - cardRect.top : event.clientY,
        width: hasCardRect ? cardRect.width : fallbackWidth,
        height: hasCardRect ? cardRect.height : fallbackHeight,
        active: false,
        dropTargetPath: null,
        liveOrder: baseOrder,
      };

      const finishSession = () => {
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
      };

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        if (!session.active) {
          const dx = moveEvent.clientX - session.startX;
          const dy = moveEvent.clientY - session.startY;
          if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
          session.active = true;
        }

        const hoveredKey = hitTestGridCard(
          gridContainerRef.current,
          session.sourcePath,
          moveEvent.clientX,
          moveEvent.clientY,
          moveEvent.target,
        );
        const hoveredItem = hoveredKey ? itemsByPathRef.current.get(hoveredKey) : undefined;

        if (!session.isFolder && hoveredItem?.is_folder) {
          session.dropTargetPath = hoveredItem.path;
        } else {
          session.dropTargetPath = null;
          if (hoveredItem) {
            session.liveOrder = reorderPaths(session.liveOrder, session.sourcePath, hoveredItem.path);
          }
        }

        setDragState({
          sourcePath: session.sourcePath,
          isFolder: session.isFolder,
          currentX: moveEvent.clientX,
          currentY: moveEvent.clientY,
          offsetX: session.offsetX,
          offsetY: session.offsetY,
          width: session.width,
          height: session.height,
          dropTargetPath: session.dropTargetPath,
          liveOrder: session.liveOrder,
        });
      };

      const onPointerUp = () => {
        const { active, dropTargetPath, liveOrder } = session;
        finishSession();
        setDragState(null);
        if (!active) return;

        // Swallow the synthetic click emitted after pointerup so dropping does
        // not also open the note or folder underneath the pointer.
        window.addEventListener("click", swallowClickAfterDrag, { capture: true, once: true });
        if (clickSwallowTimerRef.current !== null) clearTimeout(clickSwallowTimerRef.current);
        clickSwallowTimerRef.current = setTimeout(() => {
          clickSwallowTimerRef.current = null;
          window.removeEventListener("click", swallowClickAfterDrag, true);
        }, 0);

        if (!session.isFolder && dropTargetPath) {
          onMoveToFolderRef.current?.(session.sourcePath, dropTargetPath);
          return;
        }
        if (!samePathOrder(liveOrder, baseOrder)) {
          setOverrideOrder({ baseKey: itemsPropKey, paths: liveOrder });
          onReorderRef.current?.(liveOrder);
        }
      };

      const onCancel = () => {
        finishSession();
        setDragState(null);
      };
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") onCancel();
      };
      const onSelectStart = (selectEvent: Event) => {
        if (session.active) selectEvent.preventDefault();
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onCancel);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("selectstart", onSelectStart);

      sessionCleanupRef.current = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onCancel);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("selectstart", onSelectStart);
      };
    },
    [fallbackHeight, fallbackWidth, gridContainerRef, itemsPropKey],
  );

  return { orderedItems, itemsByPath, dragState, handleCardPointerDown };
}
