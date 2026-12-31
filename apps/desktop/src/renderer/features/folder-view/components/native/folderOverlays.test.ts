// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { signal } from "@workspace/utils/pure";
import type { ActiveGridDrag, SettlingGridDrag } from "../../lib/gridDrag";
import {
  GRID_DRAG_PICKUP_MS,
  GRID_DRAG_SETTLE_MS,
} from "../../lib/gridDragOverlay";
import {
  createGridDragOverlay,
  type GridDragOverlayHandle,
} from "./folderOverlays";

interface FrameQueue {
  flush(): void;
  pending(): number;
}

function installFrameQueue(): FrameQueue {
  let nextId = 1;
  const frames = new Map<number, FrameRequestCallback>();
  vi.stubGlobal(
    "requestAnimationFrame",
    (callback: FrameRequestCallback) => {
      const id = nextId;
      nextId += 1;
      frames.set(id, callback);
      return id;
    },
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
  return {
    flush() {
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, callback] of pending) callback(0);
    },
    pending: () => frames.size,
  };
}

function dragSnapshot(
  overrides: Partial<ActiveGridDrag> = {},
): ActiveGridDrag {
  return {
    sessionId: 1,
    sourcePath: "DSA/alpha.md",
    isFolder: false,
    movingCount: 1,
    currentX: 200,
    currentY: 200,
    offsetX: 0,
    offsetY: 0,
    magneticX: 0,
    magneticY: 0,
    width: 300,
    height: 360,
    sourceRect: { left: 10, top: 20, width: 300, height: 360 },
    grabX: 0.5,
    grabY: 0.5,
    dropTargetPath: null,
    liveOrder: ["DSA/alpha.md"],
    ...overrides,
  };
}

function settleSnapshot(
  overrides: Partial<SettlingGridDrag> = {},
): SettlingGridDrag {
  return {
    sessionId: 1,
    sourcePath: "DSA/alpha.md",
    isFolder: false,
    movingCount: 1,
    fromX: 100,
    fromY: 200,
    grabX: 0.5,
    grabY: 0.5,
    targetRect: { left: 300, top: 100, width: 300, height: 250 },
    ...overrides,
  };
}

const overlays: GridDragOverlayHandle[] = [];

function mountOverlay(
  drag: ReturnType<typeof signal<ActiveGridDrag | null>>,
  settling: ReturnType<typeof signal<SettlingGridDrag | null>>,
  onSettleComplete: () => void = () => {},
): HTMLElement {
  const overlay = createGridDragOverlay({
    dragState: drag,
    settlingDrag: settling,
    getLabel: () => "alpha",
    onSettleComplete,
  });
  overlays.push(overlay);
  return document.querySelector<HTMLElement>("[data-drag-ghost]")!;
}

afterEach(() => {
  for (const overlay of overlays) overlay.destroy();
  overlays.length = 0;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("createGridDragOverlay lifecycle", () => {
  it("keeps pickup state across per-frame updates and tracks the cursor once", () => {
    vi.useFakeTimers();
    const frames = installFrameQueue();
    const drag = signal<ActiveGridDrag | null>(null);
    const settling = signal<SettlingGridDrag | null>(null);
    mountOverlay(drag, settling);

    drag.set(dragSnapshot({ currentX: 200, currentY: 200 }));
    const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]")!;
    expect(ghost.dataset.dragPhase).toBe("pickup");
    expect(ghost.style.transition).toBe("none");
    expect(ghost.style.transform).toContain("scale(2.727");
    expect(frames.pending()).toBe(1);

    frames.flush();
    expect(ghost.dataset.dragPhase).toBe("active");
    expect(ghost.style.transform).toBe(
      "translate3d(145px, 138.5px, 0) scale(1, 1)",
    );
    expect(ghost.style.transition).toContain(
      `transform ${GRID_DRAG_PICKUP_MS}ms`,
    );
    expect(frames.pending()).toBe(0);

    for (let step = 1; step <= 4; step += 1) {
      vi.advanceTimersByTime(60);
      drag.set(
        dragSnapshot({
          currentX: 200 + step * 10,
          currentY: 200 + step * 5,
        }),
      );
      expect(ghost.dataset.dragPhase).toBe("active");
      expect(frames.pending()).toBe(0);
      expect(ghost.style.transform).toBe(
        `translate3d(${200 + step * 10 - 55}px, ${200 + step * 5 - 61.5}px, 0) scale(1, 1)`,
      );
    }

    expect(ghost.style.transition).toBe("none");
  });

  it("does not restart the settle animation when the target rect updates", () => {
    vi.useFakeTimers();
    const frames = installFrameQueue();
    const drag = signal<ActiveGridDrag | null>(null);
    const settling = signal<SettlingGridDrag | null>(null);
    let completed = 0;
    mountOverlay(drag, settling, () => {
      completed += 1;
      settling.set(null);
    });

    settling.set(settleSnapshot({ sessionId: 7 }));
    const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]")!;
    expect(ghost.dataset.dragPhase).toBe("settling");
    expect(ghost.style.opacity).toBe("1");
    expect(ghost.style.transform).toBe(
      "translate3d(45px, 138.5px, 0) scale(1, 1)",
    );
    expect(frames.pending()).toBe(1);

    frames.flush();
    expect(ghost.style.opacity).toBe("0");
    expect(ghost.style.transform).toBe(
      "translate3d(395px, 117px, 0) scale(0.65, 0.65)",
    );
    expect(ghost.style.transition).toContain(
      `transform ${GRID_DRAG_SETTLE_MS}ms`,
    );
    expect(frames.pending()).toBe(0);

    settling.set(
      settleSnapshot({
        sessionId: 7,
        targetRect: { left: 320, top: 110, width: 300, height: 250 },
      }),
    );
    expect(ghost.dataset.dragPhase).toBe("settling");
    expect(ghost.style.opacity).toBe("0");
    expect(ghost.style.transform).toBe(
      "translate3d(415px, 127px, 0) scale(0.65, 0.65)",
    );
    expect(frames.pending()).toBe(0);
    expect(completed).toBe(0);

    vi.advanceTimersByTime(GRID_DRAG_SETTLE_MS + 60);
    expect(completed).toBe(1);
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
  });

  it("starts a fresh pickup for a new drag session on the same source path", () => {
    vi.useFakeTimers();
    const frames = installFrameQueue();
    const drag = signal<ActiveGridDrag | null>(null);
    const settling = signal<SettlingGridDrag | null>(null);
    mountOverlay(drag, settling);

    drag.set(dragSnapshot({ sessionId: 1, sourcePath: "DSA/alpha.md" }));
    frames.flush();
    const first = document.querySelector<HTMLElement>("[data-drag-ghost]")!;
    expect(first.dataset.dragPhase).toBe("active");

    drag.set(null);
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();

    drag.set(dragSnapshot({ sessionId: 2, sourcePath: "DSA/alpha.md" }));
    const second = document.querySelector<HTMLElement>("[data-drag-ghost]")!;
    expect(second.dataset.dragPhase).toBe("pickup");
    expect(second.style.transform).toContain("scale(2.727");
  });

  it("cancels pending timers and frames on destroy", () => {
    vi.useFakeTimers();
    const frames = installFrameQueue();
    const drag = signal<ActiveGridDrag | null>(null);
    const settling = signal<SettlingGridDrag | null>(null);
    const overlay = createGridDragOverlay({
      dragState: drag,
      settlingDrag: settling,
      getLabel: () => "alpha",
      onSettleComplete: () => {},
    });

    drag.set(dragSnapshot({ sessionId: 1 }));
    overlay.destroy();
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(frames.pending()).toBe(0);
    vi.advanceTimersByTime(GRID_DRAG_PICKUP_MS + 100);
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
  });
});
