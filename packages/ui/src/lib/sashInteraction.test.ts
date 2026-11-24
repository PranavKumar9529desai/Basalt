import { afterEach, describe, expect, it, vi } from "vitest";
import { createSashInteraction } from "./sashInteraction";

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

function pointer(
  type: string,
  init: PointerEventInit = {},
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 7,
    button: 0,
    ...init,
  });
}

function attach(options: Parameters<typeof createSashInteraction>[1]) {
  const element = document.createElement("div");
  document.body.appendChild(element);
  element.setPointerCapture = vi.fn();
  element.releasePointerCapture = vi.fn();
  const sash = createSashInteraction(element, options);
  return { element, sash };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("createSashInteraction", () => {
  it("turns a pointer drag into frame-coalesced deltas and one end event", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: (event) => events.push(`start:${event.source}`),
      onChange: (delta) => events.push(`change:${delta.dx},${delta.dy}`),
      onEnd: (event) => events.push(`end:${event.source}`),
    });

    element.dispatchEvent(pointer("pointerdown", { clientX: 100, clientY: 20 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 104, clientY: 22 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 110, clientY: 30 }));
    expect(events).toEqual(["start:pointer"]);

    frames.flush();
    expect(events).toEqual(["start:pointer", "change:10,10"]);

    window.dispatchEvent(pointer("pointerup", { clientX: 112, clientY: 30 }));
    expect(events).toEqual([
      "start:pointer",
      "change:10,10",
      "change:2,0",
      "end:pointer",
    ]);
    sash.dispose();
  });

  it("captures the pointer and adopts an existing drag shield", () => {
    const frames = fakeFrames();
    const existing = document.createElement("div");
    existing.setAttribute("data-drag-shield", "");
    document.body.appendChild(existing);
    const { element } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
    });

    element.dispatchEvent(
      pointer("pointerdown", { pointerId: 11, clientX: 0, clientY: 0 }),
    );
    expect(element.setPointerCapture).toHaveBeenCalledWith(11);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);

    window.dispatchEvent(pointer("pointerup", { pointerId: 11 }));
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);
    expect(existing.isConnected).toBe(true);
  });

  it("creates one drag shield for overlapping sash drags and removes it on release", () => {
    const frames = fakeFrames();
    const first = attach({ orientation: "vertical", frameScheduler: frames.scheduler });
    const second = attach({ orientation: "horizontal", frameScheduler: frames.scheduler });

    first.element.dispatchEvent(pointer("pointerdown", { pointerId: 1 }));
    second.element.dispatchEvent(pointer("pointerdown", { pointerId: 2 }));
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);

    window.dispatchEvent(pointer("pointerup", { pointerId: 1 }));
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);
    window.dispatchEvent(pointer("pointerup", { pointerId: 2 }));
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
  });

  it("acquires the drag shield on programmatic start and releases it on end or cancel", () => {
    const { sash } = attach({ orientation: "vertical" });
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);

    sash.start("keyboard");
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);
    sash.change({ dx: 4, dy: 0 });
    sash.end("keyboard");
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);

    sash.start("pointer");
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);
    sash.cancel("escape");
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
    sash.dispose();
  });

  it("cancels on Escape or pointercancel without emitting an end", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { element } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: () => events.push("start"),
      onChange: (delta) => events.push(`change:${delta.dx}`),
      onEnd: () => events.push("end"),
      onCancel: (event) => events.push(`cancel:${event.reason}`),
    });

    element.dispatchEvent(pointer("pointerdown", { clientX: 0 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 8 }));
    frames.flush();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(events).toEqual(["start", "change:8", "cancel:escape"]);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);

    window.dispatchEvent(pointer("pointermove", { clientX: 20 }));
    frames.flush();
    window.dispatchEvent(pointer("pointerup", { clientX: 20 }));
    expect(events).toEqual(["start", "change:8", "cancel:escape"]);

    element.dispatchEvent(pointer("pointerdown", { clientX: 0 }));
    window.dispatchEvent(pointer("pointercancel"));
    expect(events.at(-1)).toBe("cancel:pointer-cancel");
  });

  it("steps with arrow keys and a larger Shift step", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: (event) => events.push(`start:${event.source}`),
      onChange: (delta) => events.push(`change:${delta.dx},${delta.dy}`),
      onEnd: (event) => events.push(`end:${event.source}`),
    });
    const press = (key: string, shiftKey = false) =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      );

    press("ArrowRight");
    press("ArrowRight", true);
    press("ArrowLeft");
    press("ArrowUp");
    expect(events).toEqual([
      "start:keyboard",
      "change:10,0",
      "end:keyboard",
      "start:keyboard",
      "change:50,0",
      "end:keyboard",
      "start:keyboard",
      "change:-10,0",
      "end:keyboard",
    ]);
    sash.dispose();
  });

  it("steps along the sash axis and stops at reported limits", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "horizontal",
      frameScheduler: frames.scheduler,
      onChange: (delta) => events.push(`${delta.dx},${delta.dy}`),
    });
    const press = (key: string) =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );

    press("ArrowDown");
    expect(events).toEqual(["0,10"]);
    sash.setState("disabled");
    press("ArrowUp");
    sash.setState("at-maximum");
    press("ArrowDown");
    expect(events).toEqual(["0,10"]);
    press("ArrowUp");
    sash.setState("at-minimum");
    press("ArrowUp");
    expect(sash.state).toBe("at-minimum");
    press("ArrowDown");
    expect(events).toEqual(["0,10", "0,-10", "0,10"]);
    sash.dispose();
  });

  it("exposes explicit lifecycle methods and discards pending deltas on cancel", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: (event) => events.push(`start:${event.source}`),
      onChange: (delta) => events.push(`change:${delta.dx},${delta.dy}`),
      onEnd: (event) => events.push(`end:${event.source}`),
      onCancel: (event) => events.push(`cancel:${event.reason}`),
      onReset: (event) => events.push(`reset:${event.source}`),
    });

    sash.start("keyboard");
    sash.change({ dx: 3, dy: 4 });
    frames.flush();
    sash.end("keyboard");
    sash.reset("reset");
    sash.start("pointer");
    sash.change({ dx: 1, dy: 0 });
    sash.cancel("escape");
    expect(events).toEqual([
      "start:keyboard",
      "change:3,4",
      "end:keyboard",
      "reset:reset",
      "start:pointer",
      "cancel:escape",
    ]);
    sash.dispose();
  });

  it("emits reset on double-click", () => {
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      onReset: (event) => events.push(event.source),
    });

    element.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(events).toEqual(["double-click"]);
    sash.dispose();
  });

  it("requires a long press for touch and fires haptics", () => {
    vi.useFakeTimers();
    const frames = fakeFrames();
    const events: string[] = [];
    const haptics = vi.fn();
    const { element, sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      haptics,
      onStart: () => events.push("start"),
      onChange: (delta) => events.push(`change:${delta.dx}`),
      onEnd: () => events.push("end"),
    });

    element.dispatchEvent(
      pointer("pointerdown", { pointerType: "touch", clientX: 0, clientY: 0 }),
    );
    vi.advanceTimersByTime(200);
    window.dispatchEvent(
      pointer("pointermove", { pointerType: "touch", clientX: 4 }),
    );
    frames.flush();
    expect(events).toEqual([]);

    vi.advanceTimersByTime(100);
    expect(events).toEqual(["start"]);
    expect(haptics).toHaveBeenCalledWith(10);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);

    window.dispatchEvent(
      pointer("pointermove", { pointerType: "touch", clientX: 14 }),
    );
    frames.flush();
    expect(events).toEqual(["start", "change:10"]);
    window.dispatchEvent(pointer("pointerup", { pointerType: "touch", clientX: 14 }));
    expect(events.at(-1)).toBe("end");
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
    sash.dispose();
  });

  it("treats touch movement before the long press as a scroll", () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      onStart: () => events.push("start"),
    });

    element.dispatchEvent(pointer("pointerdown", { pointerType: "touch", clientX: 0 }));
    window.dispatchEvent(pointer("pointermove", { pointerType: "touch", clientX: 16 }));
    vi.advanceTimersByTime(500);
    expect(events).toEqual([]);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
    sash.dispose();
  });

  it("drops a touch press cancelled before the long press without a late start or shield", () => {
    vi.useFakeTimers();
    const frames = fakeFrames();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: () => events.push("start"),
      onChange: () => events.push("change"),
      onCancel: (event) => events.push(`cancel:${event.reason}`),
    });

    element.dispatchEvent(
      pointer("pointerdown", { pointerType: "touch", clientX: 0, clientY: 0 }),
    );
    window.dispatchEvent(pointer("pointercancel", { pointerType: "touch" }));
    vi.advanceTimersByTime(1000);
    window.dispatchEvent(
      pointer("pointermove", { pointerType: "touch", clientX: 40 }),
    );
    frames.flush();

    expect(events).toEqual([]);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
    sash.dispose();
  });

  it("emits reset on a touch double-tap", () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      onReset: (event) => events.push(event.source),
    });
    const tap = () => {
      element.dispatchEvent(pointer("pointerdown", { pointerType: "touch", clientX: 5 }));
      window.dispatchEvent(pointer("pointerup", { pointerType: "touch", clientX: 5 }));
    };

    tap();
    vi.advanceTimersByTime(100);
    tap();
    expect(events).toEqual(["double-tap"]);
    sash.dispose();
  });

  it("exposes separator role, orientation, and hit-target sizing", () => {
    const vertical = attach({ orientation: "vertical" });
    expect(vertical.element.getAttribute("role")).toBe("separator");
    expect(vertical.element.getAttribute("aria-orientation")).toBe("vertical");
    expect(vertical.element.getAttribute("aria-label")).toBe("Resize sash");
    expect(vertical.element.getAttribute("tabindex")).toBe("0");
    expect(vertical.element.style.cursor).toBe("col-resize");
    expect(vertical.element.style.touchAction).toBe("none");
    expect(vertical.element.style.width).toBe("4px");
    vertical.sash.dispose();

    const horizontal = attach({ orientation: "horizontal", label: "Resize rows" });
    expect(horizontal.element.getAttribute("aria-orientation")).toBe("horizontal");
    expect(horizontal.element.getAttribute("aria-label")).toBe("Resize rows");
    expect(horizontal.element.style.cursor).toBe("row-resize");
    expect(horizontal.element.style.height).toBe("4px");
    horizontal.sash.dispose();
  });

  it("dispose removes listeners, the shield, and a pending delta", () => {
    const frames = fakeFrames();
    const events: string[] = [];
    const { element, sash } = attach({
      orientation: "vertical",
      frameScheduler: frames.scheduler,
      onStart: () => events.push("start"),
      onChange: () => events.push("change"),
      onEnd: () => events.push("end"),
    });

    element.dispatchEvent(pointer("pointerdown", { clientX: 0 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 8 }));
    sash.dispose();
    frames.flush();
    window.dispatchEvent(pointer("pointerup", { clientX: 20 }));
    element.dispatchEvent(pointer("pointerdown", { clientX: 0 }));
    expect(events).toEqual(["start"]);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
  });
});
