// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useEventListener } from "./eventListener";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useEventListener", () => {
  it("invokes the handler with the dispatched event", () => {
    const target = new EventTarget();
    const handler = vi.fn();

    renderHook(() => useEventListener<KeyboardEvent>(target, "keydown", handler));
    act(() => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0].key).toBe("Escape");
  });

  it("subscribes once while the handler identity churns, and reads the latest values", () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, "addEventListener");
    let seen = "";

    const { rerender } = renderHook(
      ({ label }: { label: string }) =>
        useEventListener(target, "ping", () => {
          seen = label;
        }),
      { initialProps: { label: "first" } },
    );

    rerender({ label: "second" });
    rerender({ label: "third" });

    expect(add).toHaveBeenCalledTimes(1);
    act(() => {
      target.dispatchEvent(new Event("ping"));
    });
    expect(seen).toBe("third");
  });

  it("attaches and detaches with the enabled flag", () => {
    const target = new EventTarget();
    const handler = vi.fn();

    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useEventListener(target, "ping", handler, { enabled }),
      { initialProps: { enabled: false } },
    );

    act(() => {
      target.dispatchEvent(new Event("ping"));
    });
    expect(handler).not.toHaveBeenCalled();

    rerender({ enabled: true });
    act(() => {
      target.dispatchEvent(new Event("ping"));
    });
    expect(handler).toHaveBeenCalledTimes(1);

    rerender({ enabled: false });
    act(() => {
      target.dispatchEvent(new Event("ping"));
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("removes the listener on unmount", () => {
    const target = new EventTarget();
    const handler = vi.fn();

    const { unmount } = renderHook(() =>
      useEventListener(target, "ping", handler),
    );
    unmount();

    target.dispatchEvent(new Event("ping"));
    expect(handler).not.toHaveBeenCalled();
  });

  it("is inert with a null target", () => {
    const handler = vi.fn();
    expect(() => renderHook(() => useEventListener(null, "ping", handler))).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });
});
