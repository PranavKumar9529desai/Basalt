import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineContext } from "./context";
import { attachLeafVisibility } from "./visibility";

type IOCallback = (entries: Array<{ isIntersecting: boolean }>) => void;

interface FakeDocument {
  hidden: boolean;
  listeners: Map<string, Set<() => void>>;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
  dispatch(type: string): void;
}

let fakeDocument: FakeDocument;
let observerCallbacks: IOCallback[];

function installFakes(): void {
  fakeDocument = {
    hidden: false,
    listeners: new Map(),
    addEventListener(type, fn) {
      const set = this.listeners.get(type) ?? new Set();
      set.add(fn);
      this.listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of this.listeners.get(type) ?? []) fn();
    },
  };
  observerCallbacks = [];
  class FakeIntersectionObserver {
    constructor(cb: IOCallback) {
      observerCallbacks.push(cb);
    }
    observe(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal("document", fakeDocument);
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
}

function fireIntersecting(isIntersecting: boolean): void {
  for (const cb of observerCallbacks) cb([{ isIntersecting }]);
}

function makeContext() {
  const postMessage = vi.fn();
  const listener = vi.fn();
  const ctx = {
    glRef: { current: { clientWidth: 640 } },
    wrapRef: { current: null },
    visibleRef: { current: true },
    dirtyRef: { current: false },
    workerRef: { current: { postMessage } },
    visibilityListenersRef: { current: new Set([listener]) },
  } as unknown as EngineContext;
  return { ctx, postMessage, listener };
}

beforeEach(() => {
  installFakes();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("attachLeafVisibility", () => {
  it("pauses the worker and notifies on hide, resumes on show", () => {
    const { ctx, postMessage, listener } = makeContext();
    const handle = attachLeafVisibility(ctx);

    fireIntersecting(false);
    expect(ctx.visibleRef.current).toBe(false);
    expect(postMessage).toHaveBeenCalledWith({ action: "pause" });
    expect(listener).toHaveBeenCalledWith(false);

    postMessage.mockClear();
    listener.mockClear();
    ctx.dirtyRef.current = false;
    fireIntersecting(true);
    expect(ctx.visibleRef.current).toBe(true);
    expect(ctx.dirtyRef.current).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ action: "resume" });
    expect(listener).toHaveBeenCalledWith(true);

    handle.destroy();
  });

  it("treats a hidden document as hidden even when intersecting", () => {
    const { ctx } = makeContext();
    const handle = attachLeafVisibility(ctx);
    fireIntersecting(true);

    fakeDocument.hidden = true;
    fakeDocument.dispatch("visibilitychange");
    expect(ctx.visibleRef.current).toBe(false);

    fakeDocument.hidden = false;
    fakeDocument.dispatch("visibilitychange");
    expect(ctx.visibleRef.current).toBe(true);

    handle.destroy();
  });

  it("does not re-notify on duplicate transitions", () => {
    const { ctx, postMessage, listener } = makeContext();
    const handle = attachLeafVisibility(ctx);

    fireIntersecting(false);
    fireIntersecting(false);
    expect(
      postMessage.mock.calls.filter((c) => c[0].action === "pause"),
    ).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    handle.destroy();
  });
});
