import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexingSnapshotSource } from "../hooks/useIndexingSnapshot";
import { IndexingProgressToast } from "./IndexingProgressToast";

function fakeSource(
  initial: IndexingSnapshotSource["indexingSnapshot"],
): IndexingSnapshotSource & { set: (s: IndexingSnapshotSource["indexingSnapshot"]) => void } {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    get indexingSnapshot() {
      return snapshot;
    },
    subscribeIndexing(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

describe("IndexingProgressToast", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing when idle and progress while indexing", () => {
    const source = fakeSource({ isIndexing: false, progress: null, settleEpoch: 0 });
    const { rerender } = render(<IndexingProgressToast vault={source} />);
    expect(screen.queryByText("Indexing vault…")).not.toBeInTheDocument();

    act(() => {
      source.set({
        isIndexing: true,
        progress: { total: 10, indexed: 4, percentage: 40 },
        settleEpoch: 0,
      });
    });
    rerender(<IndexingProgressToast vault={source} />);
    expect(screen.getByText("Indexing vault…")).toBeInTheDocument();
  });

  it("lingers complete after settle, then hides; dismiss hides now", () => {
    vi.useFakeTimers();
    const source = fakeSource({
      isIndexing: true,
      progress: { total: 10, indexed: 4, percentage: 40 },
      settleEpoch: 0,
    });
    render(<IndexingProgressToast vault={source} />);

    act(() => {
      source.set({
        isIndexing: false,
        progress: { total: 10, indexed: 10, percentage: 100 },
        settleEpoch: 1,
      });
    });
    expect(screen.getByText("Indexing complete")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.queryByText("Indexing complete")).not.toBeInTheDocument();

    act(() => {
      source.set({
        isIndexing: true,
        progress: { total: 5, indexed: 1, percentage: 20 },
        settleEpoch: 1,
      });
    });
    fireEvent.click(screen.getByLabelText("Dismiss"));
    expect(screen.queryByText("Indexing vault…")).not.toBeInTheDocument();
  });

  it("clears the complete linger when a reset lands inside the window", () => {
    vi.useFakeTimers();
    const source = fakeSource({
      isIndexing: true,
      progress: { total: 10, indexed: 4, percentage: 40 },
      settleEpoch: 0,
    });
    render(<IndexingProgressToast vault={source} />);

    act(() => {
      source.set({
        isIndexing: false,
        progress: { total: 10, indexed: 10, percentage: 100 },
        settleEpoch: 1,
      });
    });
    expect(screen.getByText("Indexing complete")).toBeInTheDocument();

    // Vault switch inside the linger window: reset publishes null progress.
    act(() => {
      source.set({ isIndexing: false, progress: null, settleEpoch: 2 });
    });
    expect(screen.queryByText("Indexing complete")).not.toBeInTheDocument();
  });
});
