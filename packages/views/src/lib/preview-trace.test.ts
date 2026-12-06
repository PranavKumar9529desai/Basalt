import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emitPreviewEvent,
  registerPreviewCacheReset,
  resetAllPreviewCaches,
  setPreviewObserver,
  type PreviewTraceEvent,
} from "./preview-trace";

describe("preview-trace", () => {
  afterEach(() => {
    setPreviewObserver(null);
  });

  it("is a no-op when no observer is installed", () => {
    expect(() =>
      emitPreviewEvent({
        stage: "load",
        path: "note.md",
        viewType: "markdown",
        variant: "compact",
      }),
    ).not.toThrow();
  });

  it("delivers events to the installed observer and stops after dispose", () => {
    const received: PreviewTraceEvent[] = [];
    const dispose = setPreviewObserver((event) => {
      received.push(event);
    });

    emitPreviewEvent({
      stage: "load",
      path: "a.md",
      viewType: "markdown",
      variant: "compact",
      cached: false,
      durationMs: 4.2,
    });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      stage: "load",
      path: "a.md",
      cached: false,
    });

    dispose();
    emitPreviewEvent({
      stage: "settled",
      path: "a.md",
      viewType: "markdown",
      variant: "compact",
    });
    expect(received).toHaveLength(1);
  });

  it("invokes registered cache resets and respects unregister", () => {
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registerPreviewCacheReset(first);
    const unregisterSecond = registerPreviewCacheReset(second);

    resetAllPreviewCaches();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    unregisterFirst();
    resetAllPreviewCaches();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);

    unregisterSecond();
  });
});
