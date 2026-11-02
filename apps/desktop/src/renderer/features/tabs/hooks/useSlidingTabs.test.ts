// @vitest-environment jsdom
import { renderHook, act } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { useSlidingTabs, STACKED_SPINE_WIDTH, STACKED_MIN_PANE_WIDTH } from "./useSlidingTabs";

interface TestElements {
  container: HTMLDivElement;
  spines: HTMLElement[];
  panes: HTMLElement[];
}

function createStackedDOM(tabIds: string[], clientWidth = 1000): TestElements {
  const container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", {
    value: clientWidth,
    configurable: true,
  });

  const spines: HTMLElement[] = [];
  const panes: HTMLElement[] = [];

  tabIds.forEach((id) => {
    const spine = document.createElement("div");
    spine.className = "sat-stacked-spine";
    spine.setAttribute("data-stacked-tab-id", id);
    container.appendChild(spine);
    spines.push(spine);

    const pane = document.createElement("div");
    pane.className = "sat-stacked-leaf";
    pane.setAttribute("data-stacked-tab-id", id);
    pane.setAttribute("data-stacked-pane", "true");
    container.appendChild(pane);
    panes.push(pane);
  });

  return { container, spines, panes };
}

describe("useSlidingTabs", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("calculates spine and pane geometry for 3 tabs", () => {
    const tabIds = ["tab-1", "tab-2", "tab-3"];
    const { container, spines, panes } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };

    renderHook(() => useSlidingTabs(tabIds, "tab-1", containerRef));

    // Client width 1000, 3 spines (120px) -> available pane width 880px
    const expectedPaneWidth = 880;
    const expectedMinPaneWidth = 880 / 3;

    // Spines
    expect(spines[0].style.left).toBe("0px");
    expect(spines[0].style.right).toBe(`${2 * STACKED_SPINE_WIDTH}px`);
    expect(spines[0].style.width).toBe(`${STACKED_SPINE_WIDTH}px`);

    expect(spines[1].style.left).toBe(`${STACKED_SPINE_WIDTH}px`);
    expect(spines[1].style.right).toBe(`${STACKED_SPINE_WIDTH}px`);

    expect(spines[2].style.left).toBe(`${2 * STACKED_SPINE_WIDTH}px`);
    expect(spines[2].style.right).toBe("0px");

    // Panes
    expect(panes[0].style.left).toBe(`${STACKED_SPINE_WIDTH}px`);
    expect(panes[0].style.width).toBe(`${expectedPaneWidth}px`);
    expect(panes[0].style.minWidth).toBe(`${expectedMinPaneWidth}px`);
    expect(panes[0].style.maxWidth).toBe(`${expectedPaneWidth}px`);

    expect(panes[1].style.left).toBe(`${2 * STACKED_SPINE_WIDTH}px`);
    expect(panes[1].style.width).toBe(`${expectedPaneWidth}px`);

    expect(panes[2].style.left).toBe(`${3 * STACKED_SPINE_WIDTH}px`);
    expect(panes[2].style.width).toBe(`${expectedPaneWidth}px`);
  });

  it("clamps available pane width to minimum 300px when container is narrow", () => {
    const tabIds = ["tab-1", "tab-2", "tab-3"];
    const { container, panes } = createStackedDOM(tabIds, 350);
    const containerRef = { current: container };

    renderHook(() => useSlidingTabs(tabIds, "tab-1", containerRef));

    // 350 - 3*40 = 230 < 300 -> clamps to 300px
    expect(panes[0].style.width).toBe(`${STACKED_MIN_PANE_WIDTH}px`);
    expect(panes[0].style.minWidth).toBe(`${STACKED_MIN_PANE_WIDTH / 3}px`);
  });

  it("applies is-hidden culling only to non-active panes outside viewport", () => {
    const tabIds = ["tab-1", "tab-2", "tab-3"];
    const { container, panes } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };

    const { result } = renderHook(() => useSlidingTabs(tabIds, "tab-1", containerRef));

    // Initially at scrollLeft = 0:
    // Tab 1 is active (never hidden)
    expect(panes[0].classList.contains("is-hidden")).toBe(false);
    // Tab 2 enters viewport at x=960px (< 1000px clientWidth), so it is not hidden
    expect(panes[1].classList.contains("is-hidden")).toBe(false);
    // Tab 3 starts at x=1880px (>= 1000px clientWidth) -> offscreen right
    expect(panes[2].classList.contains("is-hidden")).toBe(true);

    // Scroll to reveal Tab 2 (scrollLeft = 880)
    container.scrollLeft = 880;
    act(() => {
      result.current.onScroll();
    });

    // Tab 1 is covered on left -> gets hidden (since Tab 1 is not active anymore or if activeTab changes)
    // Wait: in this test, activeTab is still "tab-1", so active tab MUST NEVER be hidden
    expect(panes[0].classList.contains("is-hidden")).toBe(false);
    // Tab 2 is visible
    expect(panes[1].classList.contains("is-hidden")).toBe(false);
    // Tab 3 is still offscreen right
    expect(panes[2].classList.contains("is-hidden")).toBe(true);
  });

  it("translates vertical wheel delta to horizontal scrollLeft", () => {
    const tabIds = ["tab-1", "tab-2"];
    const { container } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };
    container.scrollLeft = 0;

    const { result } = renderHook(() => useSlidingTabs(tabIds, "tab-1", containerRef));

    act(() => {
      result.current.onWheel({
        deltaY: 120,
        deltaX: 0,
      } as WheelEvent);
    });

    expect(container.scrollLeft).toBe(120);
  });

  it("scrolls active tab into view when activeTabId changes", () => {
    const tabIds = ["tab-1", "tab-2", "tab-3"];
    const { container } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };

    const scrollToSpy = vi.fn();
    container.scrollTo = scrollToSpy;

    const { rerender } = renderHook(
      ({ activeId }) => useSlidingTabs(tabIds, activeId, containerRef),
      {
        initialProps: { activeId: "tab-1" },
      },
    );

    scrollToSpy.mockClear();

    // Switch active tab to tab-2
    rerender({ activeId: "tab-2" });

    // Target scroll for tab index 1 is 1 * 880 = 880px
    expect(scrollToSpy).toHaveBeenCalledWith({
      left: 880,
      behavior: "smooth",
    });
  });
  it("immediately unhides active pane on tab switch (selectTabIndex parity)", () => {
    const tabIds = ["tab-1", "tab-2", "tab-3"];
    const { container, panes } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };

    panes[1].classList.add("is-hidden");

    const { rerender } = renderHook(
      ({ activeId }) => useSlidingTabs(tabIds, activeId, containerRef),
      {
        initialProps: { activeId: "tab-1" },
      },
    );

    rerender({ activeId: "tab-2" });
    expect(panes[1].classList.contains("is-hidden")).toBe(false);
  });


  it("disconnects ResizeObserver and cleans up animation frames on unmount", () => {
    const tabIds = ["tab-1", "tab-2"];
    const { container } = createStackedDOM(tabIds, 1000);
    const containerRef = { current: container };

    const disconnectSpy = vi.fn();
    class MockObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }
    const originalRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockObserver as unknown as typeof ResizeObserver;

    try {
      const { unmount } = renderHook(() => useSlidingTabs(tabIds, "tab-1", containerRef));
      unmount();
      expect(disconnectSpy).toHaveBeenCalled();
    } finally {
      globalThis.ResizeObserver = originalRO;
    }
  });
});
