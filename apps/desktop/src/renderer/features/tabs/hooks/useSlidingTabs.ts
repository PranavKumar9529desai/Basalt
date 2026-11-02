import { useCallback, useEffect, useRef } from "react";
import type { RefObject, UIEvent, WheelEvent } from "react";
import {
  STACKED_SPINE_WIDTH,
  STACKED_MIN_PANE_WIDTH,
  computeStackedLayout,
  computeCullingStates,
  computeScrollTarget,
  findSpineAndPane,
  applyStackedLayoutToDOM,
  applyCullingToDOM,
} from "../lib/slidingGeometry";

export { STACKED_SPINE_WIDTH, STACKED_MIN_PANE_WIDTH };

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
  const activeTabId = isOptionsObject
    ? tabIdsOrOptions.activeTabId
    : (maybeActiveTabId ?? null);
  const containerRef = isOptionsObject
    ? tabIdsOrOptions.containerRef
    : maybeContainerRef!;

  const rafIdRef = useRef<number | null>(null);
  const prevActiveTabIdRef = useRef<string | null>(activeTabId);
  const isMountedRef = useRef(false);

  const resolveElements = useCallback(() => {
    const container = containerRef.current;
    if (!container || tabIds.length === 0) return null;

    const spines: HTMLElement[] = [];
    const panes: HTMLElement[] = [];
    const spineWidths: number[] = [];
    const paneWidths: number[] = [];
    const defaultPaneWidth = Math.max(
      STACKED_MIN_PANE_WIDTH,
      (container.clientWidth || 800) - tabIds.length * STACKED_SPINE_WIDTH,
    );

    for (let i = 0; i < tabIds.length; i++) {
      const { spine, pane } = findSpineAndPane(container, tabIds[i]);
      if (!spine || !pane) return null;
      spines.push(spine);
      panes.push(pane);
      spineWidths.push(spine.offsetWidth || STACKED_SPINE_WIDTH);
      paneWidths.push(pane.offsetWidth || defaultPaneWidth);
    }

    return { container, spines, panes, spineWidths, paneWidths };
  }, [containerRef, tabIds]);

  const updateCulling = useCallback(() => {
    const data = resolveElements();
    if (!data) return;

    const activeIndex = activeTabId ? tabIds.indexOf(activeTabId) : -1;
    const isHidden = computeCullingStates(
      data.spineWidths,
      data.paneWidths,
      data.container.scrollLeft,
      data.container.clientWidth || 800,
      activeIndex,
    );

    applyCullingToDOM(data.panes, isHidden);
  }, [resolveElements, activeTabId, tabIds]);

  const updateGeometry = useCallback(() => {
    const data = resolveElements();
    if (!data) return;

    const activeIndex = activeTabId ? tabIds.indexOf(activeTabId) : -1;
    const layout = computeStackedLayout(
      tabIds.length,
      data.spineWidths,
      data.container.clientWidth || 800,
      activeIndex,
    );

    data.container.style.setProperty(
      "--sat-tab-stacked-pane-width",
      `${layout.availablePaneWidth}px`,
    );

    applyStackedLayoutToDOM(data.spines, data.panes, layout);
    updateCulling();
  }, [resolveElements, tabIds, activeTabId, updateCulling]);

  const scheduleGeometryUpdate = useCallback(() => {
    if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      updateGeometry();
    });
  }, [updateGeometry]);

  const scrollIntoView = useCallback(
    (tabId: string, smooth = true) => {
      const data = resolveElements();
      if (!data) return;

      const targetScroll = computeScrollTarget(
        data.spineWidths,
        data.paneWidths,
        tabIds.indexOf(tabId),
        data.container.scrollLeft,
        data.container.clientWidth || 800,
      );

      if (targetScroll !== null) {
        if (typeof data.container.scrollTo === "function") {
          data.container.scrollTo({
            behavior: smooth ? "smooth" : "auto",
            left: targetScroll,
          });
        } else {
          data.container.scrollLeft = targetScroll;
        }
      }

      updateCulling();
    },
    [resolveElements, tabIds, updateCulling],
  );

  const onScroll = useCallback(() => {
    updateCulling();
  }, [updateCulling]);

  const onWheel = useCallback(
    (event: WheelEvent<HTMLDivElement> | globalThis.WheelEvent) => {
      const container = containerRef.current;
      if (!container) return;

      if (
        event.deltaY !== 0 &&
        Math.abs(event.deltaY) >= Math.abs(event.deltaX)
      ) {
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
      observer = new ResizeObserver(() => scheduleGeometryUpdate());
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
    const container = containerRef.current;
    if (!container || !activeTabId) return;

    // Immediately unhide active pane (Obsidian selectTabIndex parity)
    const { pane } = findSpineAndPane(container, activeTabId);
    if (pane) {
      pane.classList.remove("is-hidden");
    }

    // Refresh active spine state and culling on every switch (incl. zero-distance)
    updateGeometry();

    if (!isMountedRef.current) {
      isMountedRef.current = true;
      scrollIntoView(activeTabId, false);
      window.dispatchEvent(new Event("resize"));
      return;
    }

    if (activeTabId !== prevActiveTabIdRef.current) {
      prevActiveTabIdRef.current = activeTabId;
      scrollIntoView(activeTabId, true);
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event("resize"));
      });
    }
  }, [activeTabId, containerRef, scrollIntoView, updateGeometry]);

  return {
    onScroll,
    onWheel,
    scrollIntoView,
    updateGeometry,
  };
}
