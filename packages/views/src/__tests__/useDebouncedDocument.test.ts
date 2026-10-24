import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useDebouncedDocument } from "../hooks/useDebouncedDocument";

describe("useDebouncedDocument", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not save before document is marked loaded", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "hello" });

    const { result } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-1", path: "/test.md", title: "test" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    expect(result.current.isLoaded).toBe(false);

    act(() => {
      result.current.triggerSave();
    });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(persist).not.toHaveBeenCalled();
  });

  it("saves after being marked loaded and debounced", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "saved" });

    const { result } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-1", path: "/test.md", title: "test" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("/test.md");
    });

    expect(result.current.isLoaded).toBe(true);

    act(() => {
      result.current.triggerSave();
    });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(persist).toHaveBeenCalledWith({ text: "saved" });
  });
});
