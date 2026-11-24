/**
 * Dock sash adapter: the shared interaction emits deltas, the store-core rule
 * supplies pixel bounds and collapse, and the panel's inline width is the only
 * thing that changes during a drag. The store callback fires once on release.
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DockPanel } from "@workspace/ui/components/dock";
import { dockDeltaSign, useDockSash } from "./useDockSash";

const FRAME = 1000;

interface HarnessProps {
  side: "left" | "right";
  width: number;
  collapsed?: boolean;
  onWidthChange?: (width: number) => void;
  onCollapse?: (collapsed: boolean) => void;
}

function Harness({
  side,
  width,
  collapsed = false,
  onWidthChange = () => {},
  onCollapse = () => {},
}: HarnessProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const sashRef = useRef<HTMLDivElement>(null);
  const { isResizing } = useDockSash({
    side,
    panelRef,
    handleRef: sashRef,
    width,
    collapsed,
    minWidth: 200,
    onWidthChange,
    onCollapse,
  });
  return (
    <DockPanel
      side={side}
      width={width}
      collapsed={collapsed}
      minWidth={200}
      panelRef={panelRef}
      sashRef={sashRef}
      isResizing={isResizing}
    >
      <span>content</span>
    </DockPanel>
  );
}

function pointer(type: string, init: PointerEventInit = {}) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 7,
    button: 0,
    ...init,
  });
}

let queued: Array<() => void>;

function flush() {
  for (const callback of queued.splice(0)) callback();
}

describe("useDockSash", () => {
  beforeEach(() => {
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: FRAME,
    });
    queued = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      queued.push(() => callback(0));
      return queued.length - 1;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      queued[handle] = () => {};
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document.documentElement, "clientWidth");
  });

  it("coalesces drag frames, commits the requested width once, and reuses one shield", () => {
    const onWidthChange = vi.fn();
    const { container } = render(
      <Harness side="left" width={300} onWidthChange={onWidthChange} />,
    );
    const panel = container.querySelector<HTMLElement>("[data-dock-panel]")!;
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;
    expect(sash.getAttribute("role")).toBe("separator");
    expect(sash.getAttribute("aria-label")).toBe("Resize left dock");
    expect(sash.getAttribute("tabindex")).toBe("0");

    fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(1);
    fireEvent(window, pointer("pointermove", { clientX: 40 }));
    fireEvent(window, pointer("pointermove", { clientX: 100 }));
    expect(panel.style.width).toBe("300px");
    expect(onWidthChange).not.toHaveBeenCalled();

    flush();
    expect(panel.style.width).toBe("400px");
    fireEvent(window, pointer("pointerup", { clientX: 100 }));
    expect(onWidthChange).toHaveBeenCalledTimes(1);
    expect(onWidthChange).toHaveBeenCalledWith(400);
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
  });

  it("collapses below the threshold and re-expands above it in one drag", () => {
    const onCollapse = vi.fn();
    const onWidthChange = vi.fn();
    const { container } = render(
      <Harness
        side="left"
        width={300}
        onCollapse={onCollapse}
        onWidthChange={onWidthChange}
      />,
    );
    const panel = container.querySelector<HTMLElement>("[data-dock-panel]")!;
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

    fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
    fireEvent(window, pointer("pointermove", { clientX: -300 }));
    flush();
    expect(panel.style.width).toBe("0px");
    fireEvent(window, pointer("pointermove", { clientX: -100 }));
    flush();
    expect(panel.style.width).toBe("200px");
    fireEvent(window, pointer("pointerup", { clientX: -100 }));
    expect(onCollapse).not.toHaveBeenCalled();
    expect(onWidthChange).toHaveBeenCalledWith(200);
  });

  it("commits the requested width while a narrow frame holds the clamped share", () => {
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: 240,
    });
    const onWidthChange = vi.fn();
    const { container } = render(
      <Harness side="left" width={200} onWidthChange={onWidthChange} />,
    );
    const panel = container.querySelector<HTMLElement>("[data-dock-panel]")!;
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

    fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
    fireEvent(window, pointer("pointermove", { clientX: 100 }));
    flush();
    expect(panel.style.width).toBe("200px");
    fireEvent(window, pointer("pointerup", { clientX: 100 }));
    // The dock asks for 300px even though this frame can only show 200px.
    expect(onWidthChange).toHaveBeenCalledTimes(1);
    expect(onWidthChange).toHaveBeenCalledWith(300);
  });

  it("commits a collapse when the drag ends below the threshold", () => {
    const onCollapse = vi.fn();
    const { container } = render(
      <Harness side="left" width={300} onCollapse={onCollapse} />,
    );
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

    fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
    fireEvent(window, pointer("pointermove", { clientX: -300 }));
    flush();
    fireEvent(window, pointer("pointerup", { clientX: -300 }));
    expect(onCollapse).toHaveBeenCalledWith(true);
  });

  it("restores the saved width on Escape without committing", () => {
    const onWidthChange = vi.fn();
    const { container } = render(
      <Harness side="left" width={300} onWidthChange={onWidthChange} />,
    );
    const panel = container.querySelector<HTMLElement>("[data-dock-panel]")!;
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

    fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
    fireEvent(window, pointer("pointermove", { clientX: 80 }));
    flush();
    expect(panel.style.width).toBe("380px");
    fireEvent(
      window,
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(panel.style.width).toBe("300px");
    expect(onWidthChange).not.toHaveBeenCalled();
    expect(document.querySelectorAll("[data-drag-shield]")).toHaveLength(0);
  });

  it("steps the right dock in the mirrored direction with a larger Shift step", () => {
    const onWidthChange = vi.fn();
    const { container } = render(
      <Harness side="right" width={300} onWidthChange={onWidthChange} />,
    );
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;
    const press = (key: string, shiftKey = false) =>
      fireEvent(
        sash,
        new KeyboardEvent("keydown", {
          key,
          shiftKey,
          bubbles: true,
          cancelable: true,
        }),
      );

    press("ArrowLeft");
    expect(onWidthChange).toHaveBeenCalledWith(310);
    press("ArrowRight", true);
    expect(onWidthChange).toHaveBeenLastCalledWith(250);
  });

  it("resets a dock sash to the default width on double-click", () => {
    const onWidthChange = vi.fn();
    const onCollapse = vi.fn();
    const { container } = render(
      <Harness
        side="left"
        width={500}
        onWidthChange={onWidthChange}
        onCollapse={onCollapse}
      />,
    );
    const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

    fireEvent(sash, new MouseEvent("dblclick", { bubbles: true }));
    expect(onWidthChange).toHaveBeenCalledWith(300);
    expect(onCollapse).toHaveBeenCalledWith(false);
  });

  it("resizes the right dock toward the mirrored edge in RTL", () => {
    document.documentElement.dir = "rtl";
    try {
      const onWidthChange = vi.fn();
      const { container } = render(
        <Harness side="right" width={300} onWidthChange={onWidthChange} />,
      );
      const sash = container.querySelector<HTMLElement>("[data-dock-sash]")!;

      fireEvent(sash, pointer("pointerdown", { clientX: 0 }));
      fireEvent(window, pointer("pointermove", { clientX: 100 }));
      flush();
      fireEvent(window, pointer("pointerup", { clientX: 100 }));

      expect(onWidthChange).toHaveBeenCalledWith(400);
    } finally {
      document.documentElement.removeAttribute("dir");
    }
  });
});

describe("dockDeltaSign", () => {
  it("keeps LTR deltas physical and mirrors them in RTL", () => {
    expect(dockDeltaSign("left", "ltr")).toBe(1);
    expect(dockDeltaSign("right", "ltr")).toBe(-1);
    expect(dockDeltaSign("left", "rtl")).toBe(-1);
    expect(dockDeltaSign("right", "rtl")).toBe(1);
  });
});
