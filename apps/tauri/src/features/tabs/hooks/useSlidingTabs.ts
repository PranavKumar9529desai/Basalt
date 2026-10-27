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

    const o: number[] = [];
    const a: number[] = [];
    const panes: HTMLElement[] = [];

    const defaultPaneWidth = Math.max(
      STACKED_MIN_PANE_WIDTH,
      (container.clientWidth || 800) - tabCount * STACKED_SPINE_WIDTH,
    );

    for (let s = 0; s < tabCount; s++) {
      const tabId = tabIds[s];
      const { spine, pane } = findSpineAndPane(container, tabId);
      if (spine && pane) {
        o.push(spine.offsetWidth || STACKED_SPINE_WIDTH);
        a.push(pane.offsetWidth || defaultPaneWidth);
        panes.push(pane);
      }
    }

    if (panes.length !== tabCount) return;

    const scrollLeft = container.scrollLeft;
    const clientWidth = container.clientWidth || 800;
    let h = 0;

    for (let s = 0; s < tabCount; s++) {
      const p = h + o[s];
      const d = p + a[s];
      h = d;
      const isCurrent = tabIds[s] === activeTabId;
      const leftStickyBoundary = scrollLeft + (s + 1) * o[s];
      const rightStickyBoundary =
        scrollLeft + clientWidth - (tabCount - 1 - s) * o[s];
      const f =
        !isCurrent && (d <= leftStickyBoundary || p >= rightStickyBoundary);
      panes[s].classList.toggle("is-hidden", f);
    }
  }, [containerRef, tabIds, activeTabId]);

  const updateGeometry = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const tabCount = tabIds.length;
    if (tabCount === 0) return;

    const l = container.clientWidth || 800;
    let r = 0;
    const o: number[] = [];
    const elements: { spine: HTMLElement; pane: HTMLElement }[] = [];

    for (let aIdx = 0; aIdx < tabCount; aIdx++) {
      const tabId = tabIds[aIdx];
      const { spine, pane } = findSpineAndPane(container, tabId);
      if (spine && pane) {
        elements.push({ spine, pane });
        const s = spine.offsetWidth || STACKED_SPINE_WIDTH;
        o.push(s);
        r += s;
      }
    }

    if (elements.length !== tabCount) return;

    const c = Math.max(STACKED_MIN_PANE_WIDTH, l - r);
    const u = c / tabCount;
    let h = 0;
    let p = r;

    container.style.setProperty("--sat-tab-stacked-pane-width", `${c}px`);

    for (let aIdx = 0; aIdx < tabCount; aIdx++) {
      const { spine, pane } = elements[aIdx];
      spine.style.position = "sticky";
      spine.style.left = `${h}px`;
      h += o[aIdx];
      p -= o[aIdx];
      spine.style.right = `${p}px`;
      spine.style.width = `${STACKED_SPINE_WIDTH}px`;
      spine.style.minWidth = `${STACKED_SPINE_WIDTH}px`;
      spine.style.maxWidth = `${STACKED_SPINE_WIDTH}px`;
      spine.style.flex = "0 0 auto";

      pane.style.position = "sticky";
      pane.style.left = `${h}px`;
      pane.style.minWidth = `${u}px`;
      pane.style.maxWidth = `${c}px`;
      pane.style.width = `${c}px`;
      pane.style.flex = "0 0 auto";

      const isActive = tabIds[aIdx] === activeTabId;
      spine.classList.toggle("is-active", isActive);
      spine.setAttribute("data-active", String(isActive));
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
      const defaultPaneWidth = Math.max(
        STACKED_MIN_PANE_WIDTH,
        (container.clientWidth || 800) - tabCount * STACKED_SPINE_WIDTH,
      );

      const o: number[] = [];
      const a: number[] = [];
      for (let s = 0; s < tabCount; s++) {
        const { spine, pane } = findSpineAndPane(container, tabIds[s]);
        o.push(spine?.offsetWidth || STACKED_SPINE_WIDTH);
        a.push(pane?.offsetWidth || defaultPaneWidth);
      }

      let r = 0;
      let oTotal = 0;
      let aOffset = 0;

      for (let s = 0; s < tabCount; s++) {
        const c = o[s];
        if (s <= targetIndex) {
          r += c;
          aOffset += c;
          if (s < targetIndex) {
            aOffset += a[s];
          }
        } else {
          oTotal += c;
        }
      }

      const targetPaneWidth = a[targetIndex];
      const u = aOffset - r;
      const h = aOffset + targetPaneWidth - (container.clientWidth || 800) + oTotal;
      const p = container.scrollLeft;

      if (p < h) {
        if (typeof container.scrollTo === "function") {
          container.scrollTo({
            left: h,
            behavior: smooth ? "smooth" : "auto",
          });
        } else {
          container.scrollLeft = h;
        }
      } else if (p > u) {
        if (typeof container.scrollTo === "function") {
          container.scrollTo({
            left: u,
            behavior: smooth ? "smooth" : "auto",
          });
        } else {
          container.scrollLeft = u;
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
    const container = containerRef.current;
    if (!container || !activeTabId) return;

    // Immediately unhide active pane (Obsidian selectTabIndex parity)
    const { pane } = findSpineAndPane(container, activeTabId);
    if (pane) {
      pane.classList.remove("is-hidden");
    }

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
  }, [activeTabId, containerRef, scrollIntoView]);

  return {
    onScroll,
    onWheel,
    scrollIntoView,
    updateGeometry,
  };
}
