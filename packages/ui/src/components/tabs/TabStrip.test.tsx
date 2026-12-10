/**
 * Tab strip reflow behaviour at the presentational seam. Layout and WAAPI are
 * stubbed so a test observes the plan the strip actually plays, not frames.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabStrip } from "./TabStrip";
import type { TabData } from "./types";

interface Rect {
  x: number;
  width: number;
}

let layout: { stripWidth: number; tabs: Record<string, Rect> };
let animationSpy: ReturnType<typeof vi.fn>;

const domRect = (x: number, width: number): DOMRect =>
  ({
    x,
    y: 0,
    left: x,
    top: 0,
    right: x + width,
    bottom: 35,
    width,
    height: 35,
    toJSON: () => ({}),
  }) as DOMRect;

function tabData(ids: string[]): TabData[] {
  return ids.map((id) => ({ id, title: `${id}.md` }));
}

function setLayout(ids: string[], width = 100) {
  layout.tabs = {};
  ids.forEach((id, index) => {
    layout.tabs[id] = { x: index * width, width };
  });
}

function renderedAnimations() {
  return animationSpy.mock.calls.map((call, index) => ({
    element: animationSpy.mock.contexts[index] as HTMLElement,
    frames: call[0] as Keyframe[],
  }));
}

function transformsFor(id: string): Keyframe[] {
  return renderedAnimations()
    .filter(({ element }) => element.dataset.tabId === id)
    .flatMap(({ frames }) => frames);
}

const originalClientWidth = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientWidth",
);

beforeEach(() => {
  layout = { stripWidth: 600, tabs: {} };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.headerSlot === "strip" ? layout.stripWidth : 0;
    },
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this instanceof HTMLElement) {
        if (this.dataset.headerSlot === "strip") {
          return domRect(0, layout.stripWidth);
        }
        const rect = this.dataset.tabId
          ? layout.tabs[this.dataset.tabId]
          : undefined;
        if (rect) return domRect(rect.x, rect.width);
      }
      return domRect(0, 0);
    },
  );
  animationSpy = vi.fn(
    () =>
      ({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      }) as unknown as Animation,
  );
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: animationSpy,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
  }
});

describe("TabStrip reflow", () => {
  it("does not animate on first mount", () => {
    setLayout(["a", "b", "c"]);
    render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    expect(animationSpy).not.toHaveBeenCalled();
  });

  it("displaces a survivor from its old slot and settles it at the new one", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["a", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);

    expect(transformsFor("c")).toEqual([
      { transform: "translateX(100px)" },
      { transform: "translateX(0px)" },
    ]);
  });

  it("slides every survivor after a first-tab close", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["b", "c"]);
    rerender(<TabStrip tabs={tabData(["b", "c"])} />);

    expect(transformsFor("b")[0].transform).toBe("translateX(100px)");
    expect(transformsFor("c")[0].transform).toBe("translateX(100px)");
  });

  it("has no survivor motion on a last-tab close", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["a", "b"]);
    rerender(<TabStrip tabs={tabData(["a", "b"])} />);

    expect(transformsFor("a")).toEqual([]);
    expect(transformsFor("b")).toEqual([]);
  });

  it("keeps a closing pill as an inaccessible overlay for one beat, then removes it", () => {
    vi.useFakeTimers();
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);

    setLayout(["a", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);

    const overlay = document.querySelector<HTMLElement>('[data-reflow-closing="b"]');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute("aria-hidden")).toBe("true");
    expect(overlay?.querySelector('[role="tab"]')).toBeNull();
    expect(overlay?.querySelector("[data-tab-id]")).toBeNull();
    expect(overlay?.querySelector("[tabindex]")).toBeNull();
    expect(overlay?.querySelector("button")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(document.querySelector('[data-reflow-closing="b"]')).toBeNull();
    vi.useRealTimers();
  });

  it("treats a bulk close as one coordinated beat", () => {
    setLayout(["a", "b", "c", "d"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c", "d"])} />);
    animationSpy.mockClear();

    setLayout(["a", "d"]);
    rerender(<TabStrip tabs={tabData(["a", "d"])} />);

    expect(transformsFor("d")[0].transform).toBe("translateX(200px)");
    expect(document.querySelector('[data-reflow-closing="b"]')).not.toBeNull();
    expect(document.querySelector('[data-reflow-closing="c"]')).not.toBeNull();
    expect(
      renderedAnimations().filter(({ element }) => element.dataset.tabId),
    ).toHaveLength(1);
  });

  it("does not animate a width-only change such as a resize", () => {
    setLayout(["a", "b"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b"])} />);
    animationSpy.mockClear();

    layout.tabs = { a: { x: 0, width: 140 }, b: { x: 140, width: 140 } };
    rerender(<TabStrip tabs={tabData(["a", "b"])} />);

    expect(animationSpy).not.toHaveBeenCalled();
  });

  it("transitions width in the same beat as a close", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    layout.tabs = { a: { x: 0, width: 140 }, c: { x: 140, width: 140 } };
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);

    expect(transformsFor("c")).toEqual([
      { transform: "translateX(60px)", width: "100px" },
      { transform: "translateX(0px)", width: "140px" },
    ]);
  });

  it("does not animate an active-tab change or an overflow-window shift", () => {
    setLayout(["a", "b", "c"]);
    const initial = tabData(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={initial} />);
    animationSpy.mockClear();

    rerender(
      <TabStrip tabs={initial.map((tab) => ({ ...tab, isActive: tab.id === "c" }))} />,
    );
    expect(animationSpy).not.toHaveBeenCalled();
  });

  it("does not animate a placeholder swap where no pill survives", () => {
    setLayout(["a", "b"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b"])} />);
    animationSpy.mockClear();

    setLayout(["p"]);
    rerender(<TabStrip tabs={tabData(["p"])} />);

    expect(animationSpy).not.toHaveBeenCalled();
    expect(document.querySelector("[data-reflow-closing]")).toBeNull();
  });

  it("is instant under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["a", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);

    expect(animationSpy).not.toHaveBeenCalled();
    expect(document.querySelector("[data-reflow-closing]")).toBeNull();
  });

  it("fades a mid-strip insertion in place and slides its right neighbour", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["a", "n", "b", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "n", "b", "c"])} />);

    expect(renderedAnimations().find(({ element }) => element.dataset.tabId === "n")?.frames).toEqual([
      { opacity: 0, transform: "scale(0.96)" },
      { opacity: 1, transform: "scale(1)" },
    ]);
    expect(transformsFor("b")[0].transform).toBe("translateX(-100px)");
    expect(transformsFor("c")[0].transform).toBe("translateX(-100px)");
  });

  it("slides an end insertion in from the strip clip edge", () => {
    setLayout(["a", "b"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b"])} />);
    animationSpy.mockClear();

    setLayout(["a", "b", "n"]);
    rerender(<TabStrip tabs={tabData(["a", "b", "n"])} />);

    expect(renderedAnimations().find(({ element }) => element.dataset.tabId === "n")?.frames).toEqual([
      { opacity: 0, transform: "translateX(400px)" },
      { opacity: 1, transform: "translateX(0px)" },
    ]);
  });

  it("animates a tab revealed from overflow in the follow-up pass", () => {
    layout.stripWidth = 250;
    const initial = tabData(["a", "b", "c", "d"]).map((tab) => ({
      ...tab,
      isActive: tab.id === "d",
    }));
    setLayout(["b", "c", "d"]);
    const { rerender } = render(<TabStrip tabs={initial} />);
    animationSpy.mockClear();

    setLayout(["a", "c", "d"]);
    rerender(
      <TabStrip
        tabs={tabData(["a", "c", "d"]).map((tab) => ({
          ...tab,
          isActive: tab.id === "d",
        }))}
      />,
    );

    const revealed = renderedAnimations().find(
      ({ element }) => element.dataset.tabId === "a",
    );
    expect(revealed?.frames).toEqual([
      { opacity: 0, transform: "scale(0.96)" },
      { opacity: 1, transform: "scale(1)" },
    ]);
  });

  it("never animates a hidden tab", () => {
    layout.stripWidth = 250;
    const initial = tabData(["a", "b", "c", "d"]).map((tab) => ({
      ...tab,
      isActive: tab.id === "a",
    }));
    setLayout(["a", "b", "c"]);
    render(<TabStrip tabs={initial} />);
    expect(renderedAnimations().some(({ element }) => element.dataset.tabId === "d")).toBe(false);
  });

  it("settles a reordered tab and its displaced neighbours from their pre-drop slots", () => {
    setLayout(["a", "b", "c"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    animationSpy.mockClear();

    setLayout(["b", "a", "c"]);
    rerender(<TabStrip tabs={tabData(["b", "a", "c"])} />);

    expect(transformsFor("b")[0].transform).toBe("translateX(100px)");
    expect(transformsFor("a")[0].transform).toBe("translateX(-100px)");
    expect(document.querySelector("[data-reflow-closing]")).toBeNull();
  });

  it("freezes survivor widths while the pointer stays in the strip", () => {
    setLayout(["a", "b", "c"]);
    const { rerender, container } = render(
      <TabStrip tabs={tabData(["a", "b", "c"])} />,
    );
    fireEvent.pointerOver(
      container.querySelector('[data-header-slot="strip"]') as HTMLElement,
      { relatedTarget: null },
    );
    animationSpy.mockClear();

    layout.tabs = { a: { x: 0, width: 140 }, c: { x: 140, width: 140 } };
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);

    expect(transformsFor("c")).toEqual([
      { transform: "translateX(60px)", width: "100px" },
      { transform: "translateX(0px)", width: "100px" },
    ]);
    expect((document.querySelector('[data-tab-id="c"]') as HTMLElement).style.width).toBe(
      "100px",
    );
  });

  it("settles frozen widths when the pointer leaves the strip", () => {
    setLayout(["a", "b", "c"]);
    const { rerender, container } = render(
      <TabStrip tabs={tabData(["a", "b", "c"])} />,
    );
    const strip = container.querySelector('[data-header-slot="strip"]') as HTMLElement;
    fireEvent.pointerOver(strip, { relatedTarget: null });
    layout.tabs = { a: { x: 0, width: 140 }, c: { x: 140, width: 140 } };
    rerender(<TabStrip tabs={tabData(["a", "c"])} />);
    animationSpy.mockClear();

    fireEvent.pointerOut(strip, { relatedTarget: document.body });

    const settle = renderedAnimations().find(
      ({ element }) => element.dataset.tabId === "c",
    );
    expect(settle?.frames).toEqual([
      { width: "100px" },
      { width: "140px" },
    ]);
  });

  it("forwards a repeat click in the vacated slot to the arriving tab", () => {
    setLayout(["a", "b", "c"]);
    const onCloseTab = vi.fn();
    const { rerender, container } = render(
      <TabStrip tabs={tabData(["a", "b", "c"])} onCloseTab={onCloseTab} />,
    );
    const strip = container.querySelector('[data-header-slot="strip"]') as HTMLElement;
    fireEvent.pointerOver(strip, { relatedTarget: null });
    onCloseTab.mockClear();

    setLayout(["a", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "c"])} onCloseTab={onCloseTab} />);
    fireEvent.click(document.querySelector('[data-tab-id="c"]') as HTMLElement, {
      clientX: 150,
    });

    expect(onCloseTab).toHaveBeenCalledWith("c");
  });

  it("selects tabs outside the vacated slot instead of closing them", () => {
    setLayout(["a", "b", "c"]);
    const onCloseTab = vi.fn();
    const onSelectTab = vi.fn();
    const { rerender, container } = render(
      <TabStrip
        tabs={tabData(["a", "b", "c"])}
        onCloseTab={onCloseTab}
        onSelectTab={onSelectTab}
      />,
    );
    const strip = container.querySelector('[data-header-slot="strip"]') as HTMLElement;
    fireEvent.pointerOver(strip, { relatedTarget: null });
    onCloseTab.mockClear();

    setLayout(["a", "c"]);
    rerender(
      <TabStrip
        tabs={tabData(["a", "c"])}
        onCloseTab={onCloseTab}
        onSelectTab={onSelectTab}
      />,
    );
    fireEvent.click(document.querySelector('[data-tab-id="a"]') as HTMLElement, {
      clientX: 50,
    });

    expect(onCloseTab).not.toHaveBeenCalled();
    expect(onSelectTab).toHaveBeenCalledWith("a");
  });

  it("does not forward a click on the close button itself", () => {
    setLayout(["a", "b", "c"]);
    const onCloseTab = vi.fn();
    const { rerender, container } = render(
      <TabStrip tabs={tabData(["a", "b", "c"])} onCloseTab={onCloseTab} />,
    );
    const strip = container.querySelector('[data-header-slot="strip"]') as HTMLElement;
    fireEvent.pointerOver(strip, { relatedTarget: null });
    onCloseTab.mockClear();

    setLayout(["a", "c"]);
    rerender(<TabStrip tabs={tabData(["a", "c"])} onCloseTab={onCloseTab} />);
    fireEvent.click(
      document.querySelector('[data-tab-id="c"] [aria-label=\'Close tab "c.md"\']') as HTMLElement,
      { clientX: 150 },
    );

    expect(onCloseTab).toHaveBeenCalledWith("c");
    expect(onCloseTab).toHaveBeenCalledTimes(1);
  });

  it("retargets an in-flight close instead of queueing it", () => {
    setLayout(["a", "b", "c", "d"]);
    const { rerender } = render(<TabStrip tabs={tabData(["a", "b", "c", "d"])} />);
    animationSpy.mockClear();

    setLayout(["a", "c", "d"]);
    rerender(<TabStrip tabs={tabData(["a", "c", "d"])} />);
    const first = animationSpy.mock.results[0].value as Animation;

    setLayout(["a", "d"]);
    rerender(<TabStrip tabs={tabData(["a", "d"])} />);

    expect(first.cancel).toHaveBeenCalled();
    expect(transformsFor("d")[0].transform).toBe("translateX(100px)");
  });

  it("keeps the tab list roles and order unchanged", () => {
    setLayout(["a", "b", "c"]);
    render(<TabStrip tabs={tabData(["a", "b", "c"])} />);
    expect(screen.getAllByRole("tab").map((el) => el.dataset.tabId)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});
