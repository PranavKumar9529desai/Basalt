import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useListReflow } from "./useListReflow";

interface Recorded {
  element: HTMLElement;
  frames: Keyframe[];
  animation: Animation & { finish(): void };
}

let recorded: Recorded[];
let positions = new Map<string, { left: number; top: number }>();
let visualPositions: Map<string, { left: number; top: number }> | null = null;
let reduced = false;

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function containerWith(keys: readonly string[]): HTMLDivElement {
  const container = document.createElement("div");
  for (const key of keys) {
    const row = document.createElement("div");
    row.dataset.reflowKey = key;
    container.appendChild(row);
  }
  document.body.appendChild(container);
  return container;
}

function setPositions(entries: readonly (readonly [string, number, number])[]): void {
  positions = new Map(entries.map(([key, left, top]) => [key, { left, top }]));
}

function framesFor(key: string): Keyframe[] {
  const match = [...recorded].reverse().find((entry) => entry.element.dataset.reflowKey === key);
  return match ? match.frames : [];
}

beforeEach(() => {
  recorded = [];
  setPositions([]);
  visualPositions = null;
  reduced = false;
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value(this: Element, frames: Keyframe[]) {
      let resolveFinished: () => void = () => {};
      const finished = new Promise<void>((resolve) => {
        resolveFinished = resolve;
      });
      const animation = {
        finished,
        cancel: vi.fn(() => {
          visualPositions = null;
        }),
        finish: () => resolveFinished(),
      } as unknown as Animation & { finish(): void };
      recorded.push({ element: this as HTMLElement, frames, animation });
      return animation;
    },
  });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", {
    configurable: true,
    writable: true,
    value(this: Element) {
      const key = (this as HTMLElement).dataset.reflowKey;
      if (key) {
        const point = visualPositions?.get(key) ?? positions.get(key) ?? { left: 0, top: 0 };
        return rect(point.left, point.top, 100, 20);
      }
      return rect(0, 0, 600, 320);
    },
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduced && query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    }),
  });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("useListReflow", () => {
  it("does not animate on first mount or when the key sequence is unchanged by value", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };

    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });
    expect(recorded).toEqual([]);

    rerender({ keys: ["a", "b"] });
    expect(recorded).toEqual([]);
  });

  it("slides survivors with the independent translate property and no extra nodes", () => {
    const container = containerWith(["a", "b", "c"]);
    setPositions([["a", 0, 0], ["b", 0, 20], ["c", 0, 40]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b", "c"] },
    });

    act(() => {
      setPositions([["b", 0, 0], ["a", 0, 20], ["c", 0, 40]]);
    });
    rerender({ keys: ["b", "a", "c"] });

    expect(framesFor("a")).toEqual([
      { translate: "0px -20px" },
      { translate: "0px 0px" },
    ]);
    expect(framesFor("b")).toEqual([
      { translate: "0px 20px" },
      { translate: "0px 0px" },
    ]);
    for (const entry of recorded) {
      for (const frame of entry.frames) {
        expect(frame).not.toHaveProperty("transform");
        expect(frame).not.toHaveProperty("width");
        expect(frame).not.toHaveProperty("top");
        expect(frame).not.toHaveProperty("left");
        expect(frame).not.toHaveProperty("order");
      }
    }
    expect(container.querySelectorAll("[data-reflow-key]")).toHaveLength(3);
    expect(container.children).toHaveLength(3);
  });

  it("fades newly relevant rows in at their final position", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => {
      setPositions([["a", 0, 0], ["b", 0, 20], ["c", 0, 40]]);
      container.appendChild(document.createElement("div")).dataset.reflowKey = "c";
    });
    rerender({ keys: ["a", "b", "c"] });

    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.element.dataset.reflowKey).toBe("c");
    expect(framesFor("c")).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it("removes vanished rows instantly with no ghost or overlay", () => {
    const container = containerWith(["a", "b", "c"]);
    setPositions([["a", 0, 0], ["b", 0, 20], ["c", 0, 40]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b", "c"] },
    });

    act(() => {
      setPositions([["a", 0, 0], ["c", 0, 20]]);
      container.querySelector('[data-reflow-key="b"]')?.remove();
    });
    rerender({ keys: ["a", "c"] });

    expect(recorded.some((entry) => entry.element.dataset.reflowKey === "b")).toBe(false);
    expect(container.querySelector('[data-reflow-key="b"]')).toBeNull();
    expect(container.children).toHaveLength(2);
  });

  it("retargets an interrupted beat instead of queueing it", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => setPositions([["b", 0, 0], ["a", 0, 20]]));
    rerender({ keys: ["b", "a"] });
    const first = [...recorded];
    expect(first).toHaveLength(2);

    // The first beat is still in flight: the painted rows sit between their
    // old and new slots while the committed layout is already the new order.
    act(() => {
      positions = new Map([["a", { left: 0, top: 0 }], ["b", { left: 0, top: 20 }]]);
      visualPositions = new Map([["a", { left: 0, top: 10 }], ["b", { left: 0, top: 10 }]]);
    });
    rerender({ keys: ["a", "b"] });

    for (const entry of first) expect(entry.animation.cancel).toHaveBeenCalledOnce();
    expect(recorded).toHaveLength(4);
    expect(framesFor("a")).toEqual([
      { translate: "0px 10px" },
      { translate: "0px 0px" },
    ]);
  });

  it("cancels in-flight motion as soon as reduced motion takes effect", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => setPositions([["b", 0, 0], ["a", 0, 20]]));
    rerender({ keys: ["b", "a"] });
    const running = [...recorded];
    expect(running).toHaveLength(2);

    act(() => {
      reduced = true;
    });
    rerender({ keys: ["b", "a"] });

    for (const entry of running) expect(entry.animation.cancel).toHaveBeenCalled();
    expect(recorded).toHaveLength(2);
  });

  it("cancels its animations when the list unmounts", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender, unmount } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => setPositions([["b", 0, 0], ["a", 0, 20]]));
    rerender({ keys: ["b", "a"] });
    const running = [...recorded];
    unmount();

    for (const entry of running) expect(entry.animation.cancel).toHaveBeenCalled();
  });

  it("takes a fresh baseline when motion is enabled after a source swap", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(
      ({ keys, enabled }) => useListReflow(ref, keys, enabled),
      { initialProps: { keys: ["a", "b"], enabled: false } },
    );

    act(() => setPositions([["b", 0, 0], ["a", 0, 20]]));
    rerender({ keys: ["b", "a"], enabled: false });
    expect(recorded).toEqual([]);

    rerender({ keys: ["b", "a"], enabled: true });
    expect(recorded).toEqual([]);

    act(() => setPositions([["a", 0, 0], ["b", 0, 20]]));
    rerender({ keys: ["a", "b"], enabled: true });
    expect(recorded).toHaveLength(2);
  });

  it("applies a re-rank instantly under reduced motion", () => {
    reduced = true;
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => setPositions([["b", 0, 0], ["a", 0, 20]]));
    rerender({ keys: ["b", "a"] });

    expect(recorded).toEqual([]);
  });

  it("does not animate when the same keys are re-measured after a layout change", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    // Resize, theme and font changes move measured rects without changing the
    // ordered key sequence, so there is no beat to play.
    act(() => setPositions([["a", 0, 0], ["b", 0, 48]]));
    rerender({ keys: ["a", "b"] });
    expect(recorded).toEqual([]);
  });

  it("keeps one live beat per row across rapid re-ranks", () => {
    const container = containerWith(["a", "b", "c"]);
    setPositions([["a", 0, 0], ["b", 0, 20], ["c", 0, 40]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b", "c"] },
    });

    act(() => setPositions([["b", 0, 0], ["a", 0, 20], ["c", 0, 40]]));
    rerender({ keys: ["b", "a", "c"] });
    const first = [...recorded];

    act(() => {
      positions = new Map([["b", { left: 0, top: 0 }], ["a", { left: 0, top: 20 }], ["c", { left: 0, top: 40 }]]);
      visualPositions = new Map([["a", { left: 0, top: 10 }], ["b", { left: 0, top: 10 }]]);
    });
    rerender({ keys: ["c", "b", "a"] });
    const second = recorded.slice(first.length);

    for (const entry of first) expect(entry.animation.cancel).toHaveBeenCalledOnce();
    expect(second.length).toBeGreaterThan(0);
    for (const entry of second) expect(entry.animation.cancel).not.toHaveBeenCalled();

    const settled = framesFor("a");
    expect(settled[settled.length - 1]).toEqual({ translate: "0px 0px" });
  });

  it("animates every element sharing a grouped key", () => {
    // A table column repeats its key on the header and every body cell:
    // measurement follows the first element, the beat moves them all.
    const container = containerWith(["a", "a", "b", "b"]);
    setPositions([["a", 0, 0], ["b", 100, 0]]);
    const ref = { current: container };

    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });
    expect(recorded).toEqual([]);

    act(() => {
      setPositions([["b", 0, 0], ["a", 100, 0]]);
    });
    rerender({ keys: ["b", "a"] });

    expect(recorded).toHaveLength(4);
    expect(recorded.filter((entry) => entry.element.dataset.reflowKey === "a")).toHaveLength(2);
    expect(recorded.filter((entry) => entry.element.dataset.reflowKey === "b")).toHaveLength(2);
    expect(framesFor("a")[0]).toEqual({ translate: "-100px 0px" });
    expect(framesFor("b")[0]).toEqual({ translate: "100px 0px" });
  });

  it("skips missing and zero-size rows", () => {
    const container = containerWith(["a", "b"]);
    setPositions([["a", 0, 0], ["b", 0, 20]]);
    const ref = { current: container };
    const { rerender } = renderHook(({ keys }) => useListReflow(ref, keys), {
      initialProps: { keys: ["a", "b"] },
    });

    act(() => {
      positions.set("a", { left: 0, top: 0 });
      Object.defineProperty(
        container.querySelector('[data-reflow-key="b"]')!,
        "getBoundingClientRect",
        { configurable: true, value: () => rect(0, 0, 0, 0) },
      );
    });
    rerender({ keys: ["b", "a"] });

    expect(recorded).toEqual([]);
  });
});
