import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  useIndexingProgress,
  type IndexingEventsLike,
} from "./useIndexingProgress";
import type {
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../types";

type ProgressListener = (payload: IndexingProgressPayload) => void;
type CompleteListener = (payload: IndexingCompletePayload) => void;
type ResetListener = (payload: unknown) => void;

/** In-memory `app.events` fake: one listener set per indexing topic. */
function createFakeEvents() {
  const progress = new Set<ProgressListener>();
  const complete = new Set<CompleteListener>();
  const reset = new Set<ResetListener>();
  const events = {
    on(topic: string, listener: (payload: never) => void): () => void {
      const set: Set<unknown> =
        topic === "vault:indexing-progress"
          ? progress
          : topic === "vault:indexing-complete"
            ? complete
            : reset;
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  } as unknown as IndexingEventsLike;
  return {
    events,
    emitProgress(payload: IndexingProgressPayload) {
      for (const listener of progress) listener(payload);
    },
    emitComplete(payload: IndexingCompletePayload) {
      for (const listener of complete) listener(payload);
    },
    emitReset() {
      for (const listener of reset) listener({});
    },
  };
}

describe("useIndexingProgress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("updates progress when indexing starts", () => {
    const fake = createFakeEvents();
    const { result } = renderHook(() => useIndexingProgress(fake.events));

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      fake.emitProgress({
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
    const fake = createFakeEvents();
    const { result } = renderHook(() => useIndexingProgress(fake.events));

    act(() => {
      fake.emitProgress({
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

  it("opens the gate immediately on indexing-complete and auto-dismisses after 1.5s", () => {
    const fake = createFakeEvents();
    const { result } = renderHook(() => useIndexingProgress(fake.events));

    act(() => {
      fake.emitProgress({
        total: 100,
        indexed: 50,
        percentage: 50,
        phase: "indexing",
      });
    });

    expect(result.current.isIndexing).toBe(true);
    expect(result.current.isComplete).toBe(false);

    act(() => {
      fake.emitComplete({
        total: 100,
        duration_ms: 1200,
      });
    });

    // The index is usable the moment completion lands: the gate opens now,
    // while the toast window (`isComplete`) lingers for its dismissal delay.
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(true);
    expect(result.current.percentage).toBe(100);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
  });

  it("dismisses immediately when dismiss() is called", () => {
    const fake = createFakeEvents();
    const { result } = renderHook(() => useIndexingProgress(fake.events));

    act(() => {
      fake.emitProgress({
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

  it("resets to idle on vault:reset", () => {
    const fake = createFakeEvents();
    const { result } = renderHook(() => useIndexingProgress(fake.events));

    act(() => {
      fake.emitProgress({
        total: 100,
        indexed: 50,
        percentage: 50,
        phase: "indexing",
      });
    });
    expect(result.current.isIndexing).toBe(true);

    act(() => {
      fake.emitReset();
    });

    expect(result.current.isIndexing).toBe(false);
    expect(result.current.isComplete).toBe(false);
    expect(result.current.total).toBe(0);
    expect(result.current.indexed).toBe(0);
    expect(result.current.percentage).toBe(0);
  });
});
