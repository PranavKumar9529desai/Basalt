import { afterEach, describe, expect, it, vi } from "vitest";
import type { SashOrientation } from "@workspace/ui/lib/sashInteraction";
import { attachPaneSash } from "./paneSash";

function fakeFrames() {
  const callbacks: Array<() => void> = [];
  return {
    scheduler: {
      request: (callback: () => void) => {
        callbacks.push(callback);
        return callbacks.length - 1;
      },
      cancel: (handle: number) => {
        callbacks[handle] = () => {};
      },
    },
    flush: () => {
      for (const callback of callbacks.splice(0)) callback();
    },
  };
}

function pointer(type: string, init: PointerEventInit = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 7,
    button: 0,
    ...init,
  });
}

function fixture(
  fractions = [0.5, 0.5],
  orientation: SashOrientation = "vertical",
  sashIndex = 0,
) {
  const container = document.createElement("div");
  fractions.forEach(() => {
    const child = document.createElement("div");
    child.setAttribute("data-split-child", "");
    container.appendChild(child);
  });
  const handle = document.createElement("button");
  container.appendChild(handle);
  container.getBoundingClientRect = () =>
    ({
      width: 1000,
      height: 1000,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  handle.setPointerCapture = vi.fn();
  document.body.appendChild(container);

  let current = [...fractions];
  const commit = vi.fn((next: number[]) => {
    current = next;
  });
  const frames = fakeFrames();
  const dispose = attachPaneSash({
    handle,
    container,
    orientation,
    sashIndex,
    label: "Resize pane",
    getFractions: () => current,
    commit,
    frameScheduler: frames.scheduler,
  });
  return { handle, container, commit, frames, dispose };
}

function expectFractions(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((fraction, index) => {
    expect(fraction).toBeCloseTo(expected[index], 10);
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("pane sash adapter", () => {
  it("captures the pointer, writes only styles during movement and commits once on release", () => {
    const f = fixture();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    expect(f.handle.setPointerCapture).toHaveBeenCalledWith(7);
    window.dispatchEvent(pointer("pointermove", { clientX: 200 }));
    f.frames.flush();

    expect(f.commit).not.toHaveBeenCalled();

    window.dispatchEvent(pointer("pointerup", { clientX: 200 }));
    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.6, 0.4]);
    f.dispose();
  });

  it("commits the requested fractions when the drag crosses the minimum", () => {
    const f = fixture();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 500 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 50 }));
    f.frames.flush();
    window.dispatchEvent(pointer("pointerup", { clientX: 50 }));

    expect(f.commit).toHaveBeenCalledTimes(1);
    const committed = f.commit.mock.calls[0][0];
    // The display is clamped to the 0.10 minimum, but the saved split keeps
    // the size the user asked for so the clamp cannot overwrite the request.
    expectFractions(committed, [0.05, 0.95]);
    expect(committed.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
    f.dispose();
  });

  it("restores the prior fractions on Escape without a store write", () => {
    const f = fixture();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 300 }));
    f.frames.flush();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    window.dispatchEvent(pointer("pointerup", { clientX: 300 }));
    expect(f.commit).not.toHaveBeenCalled();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 200 }));
    f.frames.flush();
    window.dispatchEvent(pointer("pointerup", { clientX: 200 }));

    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.6, 0.4]);
    f.dispose();
  });

  it("restores a sub-minimum split to its display share on Escape without a write", () => {
    const f = fixture([0.02, 0.98]);
    const children = f.container.querySelectorAll<HTMLElement>(
      "[data-split-child]",
    );
    const shares = () =>
      Array.from(children, (child) =>
        Number.parseFloat(child.style.flex.split(" ")[0] ?? ""),
      );

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 300 }));
    f.frames.flush();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    window.dispatchEvent(pointer("pointerup", { clientX: 300 }));

    expect(f.commit).not.toHaveBeenCalled();
    expect(shares()[0]).toBeCloseTo(10, 5);
    expect(shares()[1]).toBeCloseTo(90, 5);
    f.dispose();
  });

  it("marks the handle active on start and clears it on end, cancel and reset", () => {
    const f = fixture();
    const active = () => f.handle.getAttribute("data-sash-active");

    expect(active()).toBeNull();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    expect(active()).toBe("true");
    window.dispatchEvent(pointer("pointerup", { clientX: 110 }));
    expect(active()).toBeNull();

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    expect(active()).toBe("true");
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(active()).toBeNull();
    window.dispatchEvent(pointer("pointerup", { clientX: 100 }));

    f.handle.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    expect(active()).toBe("true");
    f.handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(active()).toBeNull();
    f.dispose();
  });

  it("steps with arrow keys and commits a larger step with Shift", () => {
    const f = fixture();
    const press = (key: string, shiftKey = false) =>
      f.handle.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      );

    press("ArrowRight");
    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.51, 0.49]);

    press("ArrowRight", true);
    expect(f.commit).toHaveBeenCalledTimes(2);
    expectFractions(f.commit.mock.calls[1][0], [0.56, 0.44]);
    f.dispose();
  });

  it("steps along the split axis for horizontal splits", () => {
    const f = fixture([0.5, 0.5], "horizontal");
    f.handle.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.51, 0.49]);
    f.dispose();
  });

  it("resets the adjacent panes to equal shares on double-click", () => {
    const f = fixture([0.3, 0.7]);

    f.handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));

    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.5, 0.5]);
    f.dispose();
  });

  it("accumulates a stacked dock-group drag across frames without touching the other group", () => {
    const f = fixture([1 / 3, 1 / 3, 1 / 3], "horizontal");

    f.handle.dispatchEvent(pointer("pointerdown", { clientY: 0 }));
    window.dispatchEvent(pointer("pointermove", { clientY: 40 }));
    f.frames.flush();
    window.dispatchEvent(pointer("pointermove", { clientY: 100 }));
    f.frames.flush();
    expect(f.commit).not.toHaveBeenCalled();

    window.dispatchEvent(pointer("pointerup", { clientY: 100 }));
    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [
      1 / 3 + 0.1,
      1 / 3 - 0.1,
      1 / 3,
    ]);
    f.dispose();
  });

  it("steps, cancels and resets a stacked dock-group sash on its own axis", () => {
    const f = fixture([0.2, 0.5, 0.3], "horizontal", 1);
    const press = (key: string) =>
      f.handle.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );

    press("ArrowDown");
    expect(f.commit).toHaveBeenCalledTimes(1);
    expectFractions(f.commit.mock.calls[0][0], [0.2, 0.51, 0.29]);

    f.handle.dispatchEvent(pointer("pointerdown", { clientY: 0 }));
    window.dispatchEvent(pointer("pointermove", { clientY: 80 }));
    f.frames.flush();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    window.dispatchEvent(pointer("pointerup", { clientY: 80 }));
    expect(f.commit).toHaveBeenCalledTimes(1);

    f.handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(f.commit).toHaveBeenCalledTimes(2);
    expectFractions(f.commit.mock.calls[1][0], [0.2, 0.4, 0.4]);
    f.dispose();
  });
});
