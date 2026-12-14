import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useDebouncedDocument } from "../hooks/useDebouncedDocument";
import { WorkingCopyRegistry } from "../registry/workingCopyRegistry";
import { installViewServices } from "../services/viewServicesStore";
import type { ViewServices } from "../types/services";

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

  it("discard cancels the queued save and suppresses the unmount flush", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "doomed" });

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-fixture", path: "/tmp/fixture.canvas", title: "fixture" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("/tmp/fixture.canvas");
    });
    act(() => {
      result.current.triggerSave();
    });
    act(() => {
      result.current.discard();
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(persist).not.toHaveBeenCalled();

    unmount();
    expect(persist).not.toHaveBeenCalled();
  });

  it("a dirty working copy still flushes on unmount when not discarded", () => {
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "keep me" });

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-real", path: "notes/real.canvas", title: "real" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded("notes/real.canvas");
    });
    act(() => {
      result.current.triggerSave();
    });

    unmount();
    expect(persist).toHaveBeenCalledWith({ text: "keep me" });
  });

  it("registry discardPath reaches a dirty debounced copy and clears its dirty flag", () => {
    const workingCopies = new WorkingCopyRegistry();
    installViewServices({
      workingCopies,
      markTabDirty: vi.fn(),
    } as unknown as ViewServices);
    const persist = vi.fn().mockResolvedValue(undefined);
    const serialize = vi.fn().mockReturnValue({ text: "delete me" });
    const path = "/tmp/repo-fixture.kanban";

    const { result, unmount } = renderHook(() =>
      useDebouncedDocument({
        tab: { id: "tab-bench", path, title: "bench" },
        debounceMs: 50,
        serialize,
        persist,
      }),
    );

    act(() => {
      result.current.markLoaded(path);
    });
    act(() => {
      result.current.triggerSave();
    });
    expect(workingCopies.isDirty(path)).toBe(true);

    act(() => {
      expect(workingCopies.discardPath(path)).toBe(1);
    });
    expect(workingCopies.isDirty(path)).toBe(false);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    unmount();
    expect(persist).not.toHaveBeenCalled();
  });
});
