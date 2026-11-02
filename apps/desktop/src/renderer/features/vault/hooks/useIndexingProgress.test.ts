import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useIndexingProgress } from "./useIndexingProgress";
import { useIndexingStore } from "../store";

describe("useIndexingProgress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useIndexingStore.getState().reset();
  });

  afterEach(() => {
    useIndexingStore.getState().reset();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("updates progress when indexing starts", () => {
    const { result } = renderHook(() => useIndexingProgress());

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      useIndexingStore.getState().setProgress({
        total: 100,
        indexed: 45,
        percentage: 45,
        phase: "indexing",
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.total).toBe(100);
    expect(result.current.indexed).toBe(45);
    expect(result.current.percentage).toBe(45);
    expect(result.current.isComplete).toBe(false);
  });

  it("auto-dismisses after 1.5s when progress reaches 100%", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      useIndexingStore.getState().setProgress({
        total: 100,
        indexed: 100,
        percentage: 100,
        phase: "complete",
      });
    });

    expect(result.current.isComplete).toBe(true);
    expect(result.current.isIndexing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(result.current.isIndexing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });

  it("auto-dismisses after 1.5s on indexing-complete event", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      useIndexingStore.getState().setProgress({
        total: 100,
        indexed: 50,
        percentage: 50,
        phase: "indexing",
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      useIndexingStore.getState().setComplete({
        total: 100,
        duration_ms: 1200,
      });
    });

    expect(result.current.isComplete).toBe(true);
    expect(result.current.percentage).toBe(100);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });

  it("dismisses immediately when dismiss() is called", () => {
    const { result } = renderHook(() => useIndexingProgress());

    act(() => {
      useIndexingStore.getState().setProgress({
        total: 100,
        indexed: 50,
        percentage: 50,
        phase: "indexing",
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
