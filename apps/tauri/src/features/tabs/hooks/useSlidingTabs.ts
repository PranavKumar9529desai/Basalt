import { useCallback, useEffect, useRef } from "react";
import type { RefObject, UIEvent, WheelEvent } from "react";

export const STACKED_SPINE_WIDTH = 40;
export const STACKED_MIN_PANE_WIDTH = 300;

export interface UseSlidingTabsOptions {
  tabIds: string[];
  activeTabId: string | null;
  containerRef: RefObject<HTMLDivElement | null>;
}

export interface UseSlidingTabsReturn {
  onScroll: (event?: UIEvent<HTMLDivElement> | Event) => void;
  onWheel: (event: WheelEvent<HTMLDivElement> | globalThis.WheelEvent) => void;
  scrollIntoView: (tabId: string, smooth?: boolean) => void;
  updateGeometry: () => void;
}

function findSpineAndPane(
  container: HTMLElement,
  tabId: string,
): { spine: HTMLElement | null; pane: HTMLElement | null } {
  let spine: HTMLElement | null = null;
  let pane: HTMLElement | null = null;

  try {
    const escaped =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(tabId)
        : tabId.replace(/["\\]/g, "\\$&");

    spine = container.querySelector<HTMLElement>(
      `[data-stacked-tab-id="${escaped}"]:not([data-stacked-pane]), .sat-stacked-spine[data-stacked-tab-id="${escaped}"]`,
    );
    pane = container.querySelector<HTMLElement>(
      `[data-stacked-tab-id="${escaped}"][data-stacked-pane], .sat-stacked-leaf[data-stacked-tab-id="${escaped}"]`,
    );
  } catch {
    // If selector throws on unusual characters, fall through to attribute iteration
  }

  if (!spine || !pane) {
    const children = container.querySelectorAll<HTMLElement>("[data-stacked-tab-id]");
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (el.getAttribute("data-stacked-tab-id") === tabId) {
        if (el.hasAttribute("data-stacked-pane") || el.classList.contains("sat-stacked-leaf")) {
          if (!pane) pane = el;
        } else {
          if (!spine) spine = el;
        }
      }
    }
  }

  return { spine, pane };
}

export function useSlidingTabs(
  options: UseSlidingTabsOptions,
): UseSlidingTabsReturn;
export function useSlidingTabs(
  tabIds: string[],
  activeTabId: string | null,
  containerRef: RefObject<HTMLDivElement | null>,
): UseSlidingTabsReturn;
export function useSlidingTabs(
  tabIdsOrOptions: string[] | UseSlidingTabsOptions,
  maybeActiveTabId?: string | null,
  maybeContainerRef?: RefObject<HTMLDivElement | null>,
): UseSlidingTabsReturn {
  const isOptionsObject = !Array.isArray(tabIdsOrOptions);
  const tabIds = isOptionsObject ? tabIdsOrOptions.tabIds : tabIdsOrOptions;
  const activeTabId = isOptionsObject ? tabIdsOrOptions.activeTabId : (maybeActiveTabId ?? null);
  const containerRef = isOptionsObject ? tabIdsOrOptions.containerRef : maybeContainerRef!;

  const rafIdRef = useRef<number | null>(null);
  const prevActiveTabIdRef = useRef<string | null>(activeTabId);
  const isMountedRef = useRef(false);

  const updateCulling = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const tabCount = tabIds.length;
    if (tabCount === 0) return;

    const scrollLeft = container.scrollLeft;
    const clientWidth = container.clientWidth || 800;
    const spineTotalWidth = tabCount * STACKED_SPINE_WIDTH;
    const availableWidth = Math.max(STACKED_MIN_PANE_WIDTH, clientWidth - spineTotalWidth);

    for (let i = 0; i < tabCount; i++) {
      const tabId = tabIds[i];
      const { pane } = findSpineAndPane(container, tabId);
      if (!pane) continue;

      const isActive = tabId === activeTabId;
      if (isActive) {
        pane.classList.remove("is-hidden");
        continue;
      }

      const isOffscreenLeft = i < tabCount - 1 && scrollLeft >= (i + 1) * availableWidth;
      const isOffscreenRight =
        i > 0 &&
        scrollLeft <= i * (STACKED_SPINE_WIDTH + availableWidth) + spineTotalWidth - clientWidth;

      if (isOffscreenLeft || isOffscreenRight) {
        pane.classList.add("is-hidden");
      } else {
        pane.classList.remove("is-hidden");
      }
    }
  }, [containerRef, tabIds, activeTabId]);

  const updateGeometry = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const tabCount = tabIds.length;
    if (tabCount === 0) return;

    const clientWidth = container.clientWidth || 800;
    const spineTotalWidth = tabCount * STACKED_SPINE_WIDTH;
    const availableWidth = Math.max(STACKED_MIN_PANE_WIDTH, clientWidth - spineTotalWidth);
    const minPaneWidth = availableWidth / tabCount;

    container.style.setProperty("--sat-tab-stacked-pane-width", `${availableWidth}px`);

    for (let i = 0; i < tabCount; i++) {
      const tabId = tabIds[i];
      const { spine, pane } = findSpineAndPane(container, tabId);

      const spineLeft = i * STACKED_SPINE_WIDTH;
      const spineRight = (tabCount - 1 - i) * STACKED_SPINE_WIDTH;
      const paneLeft = (i + 1) * STACKED_SPINE_WIDTH;

      if (spine) {
        spine.style.position = "sticky";
        spine.style.left = `${spineLeft}px`;
        spine.style.right = `${spineRight}px`;
        spine.style.width = `${STACKED_SPINE_WIDTH}px`;
        spine.style.minWidth = `${STACKED_SPINE_WIDTH}px`;
        spine.style.maxWidth = `${STACKED_SPINE_WIDTH}px`;
        spine.style.flex = "0 0 auto";

        const isActive = tabId === activeTabId;
        spine.classList.toggle("is-active", isActive);
        spine.setAttribute("data-active", String(isActive));
      }

      if (pane) {
        pane.style.position = "sticky";
        pane.style.left = `${paneLeft}px`;
        pane.style.width = `${availableWidth}px`;
        pane.style.minWidth = `${minPaneWidth}px`;
        pane.style.maxWidth = `${availableWidth}px`;
        pane.style.flex = "0 0 auto";
      }
    }

    updateCulling();
  }, [containerRef, tabIds, activeTabId, updateCulling]);

  const scheduleGeometryUpdate = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      updateGeometry();
    });
  }, [updateGeometry]);

  const scrollIntoView = useCallback(
    (tabId: string, smooth: boolean = true) => {
      const container = containerRef.current;
      if (!container) return;

      const targetIndex = tabIds.indexOf(tabId);
      if (targetIndex === -1) return;

      const tabCount = tabIds.length;
      const clientWidth = container.clientWidth || 800;
      const spineTotalWidth = tabCount * STACKED_SPINE_WIDTH;
      const availableWidth = Math.max(
        STACKED_MIN_PANE_WIDTH,
        clientWidth - spineTotalWidth,
      );

      // Replicate Obsidian's exact u/h boundary calculation (entry.js:98893-98911)
      let r = 0; // Cumulative spine widths for tabs <= targetIndex
      let o = 0; // Cumulative spine widths for tabs > targetIndex
      let a = 0; // Cumulative offset up to targetIndex
      for (let s = 0; s < tabCount; s++) {
        const spineW = STACKED_SPINE_WIDTH;
        if (s <= targetIndex) {
          r += spineW;
          a += spineW;
          if (s < targetIndex) {
            a += availableWidth;
          }
        } else {
          o += spineW;
        }
      }

      const u = a - r;
      const h = a + availableWidth - clientWidth + o;
      const p = container.scrollLeft;

      let targetScroll: number | null = null;
      if (p < h) {
        targetScroll = h;
      } else if (p > u) {
        targetScroll = u;
      }

      if (targetScroll !== null) {
        if (typeof container.scrollTo === "function") {
          container.scrollTo({
            left: targetScroll,
            behavior: smooth ? "smooth" : "auto",
          });
        } else {
          container.scrollLeft = targetScroll;
        }
      }

      updateCulling();
    },
    [containerRef, tabIds, updateCulling],
  );

  const onScroll = useCallback(
    (_event?: UIEvent<HTMLDivElement> | Event) => {
      updateCulling();
    },
    [updateCulling],
  );

  const onWheel = useCallback(
    (event: WheelEvent<HTMLDivElement> | globalThis.WheelEvent) => {
      const container = containerRef.current;
      if (!container) return;

      if (event.deltaY !== 0 && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
        container.scrollLeft += event.deltaY;
        updateCulling();
      }
    },
    [containerRef, updateCulling],
  );

  const tabIdsKey = tabIds.join(",");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    updateGeometry();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        scheduleGeometryUpdate();
      });
      observer.observe(container);
    }

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      observer?.disconnect();
    };
  }, [containerRef, tabIdsKey, updateGeometry, scheduleGeometryUpdate]);

  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true;
      if (activeTabId) {
        scrollIntoView(activeTabId, false);
      }
      return;
    }

    if (activeTabId && activeTabId !== prevActiveTabIdRef.current) {
      prevActiveTabIdRef.current = activeTabId;
      scrollIntoView(activeTabId, true);
    } else {
      prevActiveTabIdRef.current = activeTabId;
    }
  }, [activeTabId, scrollIntoView]);

  return {
    onScroll,
    onWheel,
    scrollIntoView,
    updateGeometry,
  };
}
