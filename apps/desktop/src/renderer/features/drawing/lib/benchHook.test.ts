import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginDrawingMountScope,
  endDrawingMountScope,
  isDrawingBenchActive,
  markDrawingReadyStage,
  notifyDrawingBenchReady,
  setDrawingBenchActiveProbe,
  waitForDrawingReady,
  type DrawingReadyHandle,
} from "./benchHook";

function apiWith(count: number): DrawingReadyHandle {
  return {
    getSceneElements: () => Array.from({ length: count }, (_, i) => ({ i })),
  };
}

afterEach(() => {
  vi.useRealTimers();
  setDrawingBenchActiveProbe(null);
  endDrawingMountScope();
});

describe("waitForDrawingReady", () => {
  it("waits until elements populate even if initial API ready had 0 elements", async () => {
    let elements: unknown[] = [];
    const fakeApi: DrawingReadyHandle = {
      getSceneElements: () => elements,
    };

    const pending = waitForDrawingReady(50, 1000);

    notifyDrawingBenchReady(fakeApi);
    elements = Array.from({ length: 50 }, (_, i) => ({ id: `el-${i}` }));
    notifyDrawingBenchReady(fakeApi);

    await expect(pending).resolves.toBe(fakeApi);
  });

  it("resolves on the first check when the mount is already hydrated", async () => {
    const fakeApi = apiWith(50);
    const pending = waitForDrawingReady(50, 1000);
    notifyDrawingBenchReady(fakeApi);
    await expect(pending).resolves.toBe(fakeApi);
  });

  it("reports the first incomplete stage and fixture scope on timeout", async () => {
    vi.useFakeTimers();
    const scope = beginDrawingMountScope("bench-drawing-500.excalidraw.md");
    const pending = waitForDrawingReady(500, 100, scope);
    markDrawingReadyStage("ipcRead", scope);

    const rejection = pending.catch((err: unknown) => err);
    vi.advanceTimersByTime(100);
    const err = await rejection;

    expect(err).toBeInstanceOf(Error);
    const message = (err as Error).message;
    expect(message).toContain('stalled at "wrapperChunkLoad"');
    expect(message).toContain("bench-drawing-500.excalidraw.md");
    expect(message).toContain("completed: ipcRead");
  });

  it("ignores signals from a different fixture mount", async () => {
    const first = beginDrawingMountScope("first.excalidraw.md");
    const second = beginDrawingMountScope("second.excalidraw.md");
    const staleApi = apiWith(2);
    const liveApi = apiWith(2);
    const pending = waitForDrawingReady(2, 1000, second);
    let settled = false;
    void pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    notifyDrawingBenchReady(staleApi, first);
    await Promise.resolve();
    expect(settled).toBe(false);

    notifyDrawingBenchReady(liveApi, second);
    await expect(pending).resolves.toBe(liveApi);
  });

  it("ignores signals from a previous generation of the same fixture", async () => {
    const previous = beginDrawingMountScope("same.excalidraw.md");
    const current = beginDrawingMountScope("same.excalidraw.md");
    const staleApi = apiWith(2);
    const liveApi = apiWith(2);
    const pending = waitForDrawingReady(2, 1000, current);
    let settled = false;
    void pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    notifyDrawingBenchReady(staleApi, previous);
    await Promise.resolve();
    expect(settled).toBe(false);

    notifyDrawingBenchReady(liveApi, current);
    await expect(pending).resolves.toBe(liveApi);
  });
});

describe("drawing bench activity probe", () => {
  it("reflects the registered probe and clears when unregistered", () => {
    expect(isDrawingBenchActive()).toBe(false);
    setDrawingBenchActiveProbe(() => true);
    expect(isDrawingBenchActive()).toBe(true);
    setDrawingBenchActiveProbe(null);
    expect(isDrawingBenchActive()).toBe(false);
  });
});
