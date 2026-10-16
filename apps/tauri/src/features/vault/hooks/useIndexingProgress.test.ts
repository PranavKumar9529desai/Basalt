import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listen } from "@tauri-apps/api/event";

import { useIndexingProgress } from "./useIndexingProgress";
import type { IndexingCompletePayload, IndexingProgressPayload } from "../types";

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(vi.fn())),
}));

type ProgressHandler = (event: { payload: IndexingProgressPayload }) => void;
type CompleteHandler = (event: { payload: IndexingCompletePayload }) => void;

describe("useIndexingProgress", () => {
  let progressHandler: ProgressHandler | null = null;
  let completeHandler: CompleteHandler | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    progressHandler = null;
    completeHandler = null;
    vi.mocked(listen).mockImplementation((event, handler) => {
      if (event === "vault://indexing-progress") {
        progressHandler = handler as ProgressHandler;
      } else if (event === "vault://indexing-complete") {
        completeHandler = handler as CompleteHandler;
      }
      return Promise.resolve(vi.fn());
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("updates progress when indexing starts", () => {
    const { result } = renderHook(() => useIndexingProgress());

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      progressHandler?.({
        payload: {
          total: 100,
          indexed: 45,
          percentage: 45,
          phase: "indexing",
        },
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(false);
    expect(result.current.total).toBe(100);
    expect(result.current.indexed).toBe(45);
    expect(result.current.percentage).toBe(45);
  });

  it("auto-dismisses after 1.5s when progress reaches 100%", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      progressHandler?.({
        payload: {
          total: 50,
          indexed: 50,
          percentage: 100,
          phase: "indexing",
        },
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(true);
    expect(result.current.percentage).toBe(100);

    // Fast-forward 1499ms: still complete
    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(true);

    // Advance past 1500ms: dismissed
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });

  it("auto-dismisses after 1.5s on indexing-complete event", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      progressHandler?.({
        payload: {
          total: 80,
          indexed: 40,
          percentage: 50,
          phase: "indexing",
        },
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      completeHandler?.({
        payload: {
          total: 80,
          duration_ms: 250,
        },
      });
    });

    expect(result.current.isComplete).toBe(true);
    expect(result.current.percentage).toBe(100);
    expect(result.current.indexed).toBe(80);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });

  it("dismisses immediately when dismiss() is called", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      progressHandler?.({
        payload: {
          total: 100,
          indexed: 20,
          percentage: 20,
          phase: "indexing",
        },
      });
    });

    expect(result.current.isIndexing).toBe(true);

    act(() => {
      result.current.dismiss();
    });

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });
});
