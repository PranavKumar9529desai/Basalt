// @vitest-environment jsdom
import { createElement, useRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTransformTranslate } from "../lib/gridDrag";
import { useGridFlip } from "./useGridFlip";

const EXPECTED_FLIP_TRANSITION =
  "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";

interface RectSpec {
  left: number;
  top: number;
  width?: number;
  height?: number;
}

function makeDomRect(spec: RectSpec): DOMRect {
  const width = spec.width ?? 200;
  const height = spec.height ?? 240;
  return {
    x: spec.left,
    y: spec.top,
    left: spec.left,
    top: spec.top,
    width,
    height,
    right: spec.left + width,
    bottom: spec.top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function FlipHarness({
  keys,
  orderKey,
  rects,
  disabled,
}: {
  keys: readonly string[];
  orderKey?: string;
  rects: Readonly<Record<string, RectSpec>>;
  disabled?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  useGridFlip({ containerRef, orderKey: orderKey ?? keys.join("\u0000"), disabled });

  return createElement(
    "div",
    { ref: containerRef, "data-testid": "flip-container" },
    keys.map((key) =>
      createElement(
        "div",
        {
          key,
          "data-grid-card-key": key,
          ref: (el: HTMLDivElement | null) => {
            if (!el) return;
            const spec = rects[key] ?? { left: 0, top: 0 };
            el.getBoundingClientRect = () => makeDomRect(spec);
          },
        },
        key,
      ),
    ),
  );
}

describe("useGridFlip", () => {
  const originalMatchMedia = window.matchMedia;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;

  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
  let nextRafId = 1;
  let cancelRafSpy: ReturnType<typeof vi.fn>;
  let rafSpy: ReturnType<typeof vi.fn>;

  function setReducedMotion(matches: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  function flushNextRaf() {
    const item = rafQueue.shift();
    if (!item) return;
    act(() => {
      item.cb(16);
    });
  }

  beforeEach(() => {
    rafQueue = [];
    nextRafId = 1;
    setReducedMotion(false);
    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.push({ id, cb });
      return id;
    });
    cancelRafSpy = vi.fn((id: number) => {
      rafQueue = rafQueue.filter((entry) => entry.id !== id);
    });
    window.requestAnimationFrame =
      rafSpy as unknown as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame =
      cancelRafSpy as unknown as typeof window.cancelAnimationFrame;
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
  });

  it("computes 2D (dx, dy) deltas in useLayoutEffect and transitions on the next animation frame", () => {
    const initialRects: Record<string, RectSpec> = {
      a: { left: 16, top: 16 },
      b: { left: 252, top: 16 },
      c: { left: 16, top: 280 },
      d: { left: 252, top: 280 },
    };

    const { container, rerender } = render(
      createElement(FlipHarness, {
        keys: ["a", "b", "c", "d"],
        rects: initialRects,
      }),
    );

    const cardA = container.querySelector('[data-grid-card-key="a"]') as HTMLElement;
    const cardB = container.querySelector('[data-grid-card-key="b"]') as HTMLElement;
    const cardC = container.querySelector('[data-grid-card-key="c"]') as HTMLElement;
    const cardD = container.querySelector('[data-grid-card-key="d"]') as HTMLElement;

    expect(cardA.style.transform).toBe("");
    expect(rafSpy).not.toHaveBeenCalled();

    const nextRects: Record<string, RectSpec> = {
      b: { left: 16, top: 16 },
      c: { left: 252, top: 16 },
      a: { left: 16, top: 280 },
      d: { left: 252, top: 280 },
    };

    rerender(
      createElement(FlipHarness, {
        keys: ["b", "c", "a", "d"],
        rects: nextRects,
      }),
    );

    expect(cardA.style.transition).toBe("none");
    expect(cardA.style.transform).toBe("translate3d(0px, -264px, 0)");

    expect(cardB.style.transition).toBe("none");
    expect(cardB.style.transform).toBe("translate3d(236px, 0px, 0)");

    expect(cardC.style.transition).toBe("none");
    expect(cardC.style.transform).toBe("translate3d(-236px, 264px, 0)");

    expect(cardD.style.transform).toBe("");
    expect(cardD.style.transition).toBe("");
    expect(rafSpy).toHaveBeenCalledTimes(1);

    flushNextRaf();

    expect(cardA.style.transition).toBe(EXPECTED_FLIP_TRANSITION);
    expect(cardA.style.transform).toBe("");
    expect(cardB.style.transition).toBe(EXPECTED_FLIP_TRANSITION);
    expect(cardB.style.transform).toBe("");
    expect(cardC.style.transition).toBe(EXPECTED_FLIP_TRANSITION);
    expect(cardC.style.transform).toBe("");

    const transitionEvent = new Event("transitionend", { bubbles: false });
    Object.defineProperty(transitionEvent, "propertyName", { value: "transform" });
    fireEvent(cardA, transitionEvent);
    expect(cardA.style.transition).toBe("");
  });

  it("skips FLIP animation cleanly when prefers-reduced-motion: reduce matches", () => {
    setReducedMotion(true);

    const { container, rerender } = render(
      createElement(FlipHarness, {
        keys: ["a", "b"],
        rects: { a: { left: 0, top: 0 }, b: { left: 240, top: 0 } },
      }),
    );

    rerender(
      createElement(FlipHarness, {
        keys: ["b", "a"],
        rects: { b: { left: 0, top: 0 }, a: { left: 240, top: 0 } },
      }),
    );

    const cardA = container.querySelector('[data-grid-card-key="a"]') as HTMLElement;
    const cardB = container.querySelector('[data-grid-card-key="b"]') as HTMLElement;

    expect(cardA.style.transform).toBe("");
    expect(cardA.style.transition).toBe("");
    expect(cardB.style.transform).toBe("");
    expect(cardB.style.transition).toBe("");
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it("cancels pending animation frame and clears inline styles on unmount", () => {
    const { container, rerender, unmount } = render(
      createElement(FlipHarness, {
        keys: ["a", "b"],
        rects: { a: { left: 0, top: 0 }, b: { left: 240, top: 0 } },
      }),
    );

    rerender(
      createElement(FlipHarness, {
        keys: ["b", "a"],
        rects: { b: { left: 0, top: 0 }, a: { left: 240, top: 0 } },
      }),
    );

    const cardA = container.querySelector('[data-grid-card-key="a"]') as HTMLElement;
    expect(cardA.style.transform).toBe("translate3d(-240px, 0px, 0)");
    expect(rafQueue).toHaveLength(1);

    unmount();

    expect(cancelRafSpy).toHaveBeenCalledTimes(1);
    expect(cardA.style.transform).toBe("");
    expect(cardA.style.transition).toBe("");
  });

  it("clears active transitions on unmount after animation frame has started", () => {
    const { container, rerender, unmount } = render(
      createElement(FlipHarness, {
        keys: ["a", "b"],
        rects: { a: { left: 0, top: 0 }, b: { left: 240, top: 0 } },
      }),
    );

    rerender(
      createElement(FlipHarness, {
        keys: ["b", "a"],
        rects: { b: { left: 0, top: 0 }, a: { left: 240, top: 0 } },
      }),
    );

    const cardA = container.querySelector('[data-grid-card-key="a"]') as HTMLElement;
    flushNextRaf();
    expect(cardA.style.transition).toBe(EXPECTED_FLIP_TRANSITION);

    unmount();

    expect(cardA.style.transition).toBe("");
    expect(cardA.style.transform).toBe("");
  });

  it("does not re-run FLIP when a new keys array has the same serialized order", () => {
    const rects = { a: { left: 0, top: 0 }, b: { left: 240, top: 0 } };
    const { rerender } = render(
      createElement(FlipHarness, { keys: ["a", "b"], rects }),
    );

    rerender(createElement(FlipHarness, { keys: ["a", "b"], rects }));
    expect(rafSpy).not.toHaveBeenCalled();

    rerender(
      createElement(FlipHarness, {
        keys: ["a", "b"],
        orderKey: "a,b|1",
        rects: { a: { left: 0, top: 0 }, b: { left: 0, top: 280 } },
      }),
    );
    expect(rafSpy).toHaveBeenCalledTimes(1);
  });

  it("parses matrix and matrix3d translations", () => {
    expect(parseTransformTranslate("none")).toEqual({ tx: 0, ty: 0 });
    expect(parseTransformTranslate("matrix(1, 0, 0, 1, 42.5, -18)")).toEqual({
      tx: 42.5,
      ty: -18,
    });
    expect(
      parseTransformTranslate(
        "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -12, 34, 0, 1)",
      ),
    ).toEqual({ tx: -12, ty: 34 });
  });
});
