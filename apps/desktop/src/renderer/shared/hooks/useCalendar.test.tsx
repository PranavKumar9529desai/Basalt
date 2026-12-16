import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCalendar, type CalendarEventsLike } from "./useCalendar";

const { hostCall } = vi.hoisted(() => ({
  hostCall: vi.fn<(endpoint: string, args?: unknown) => Promise<unknown>>(
    async () => ({}),
  ),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    // useCalendar pulls from the shared boot endpoint tables; building them
    // from a stub transport keeps every query routed through `hostCall`.
    createEndpointTables: () => ({
      queries: new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
    }),
  };
});

vi.mock("../../features/settings", () => ({
  useSetting: (key: string) =>
    key === "dailyNotesFolder" ? "Daily" : "YYYY-MM-DD",
}));

vi.mock("./usePeriodicNotes", () => ({
  openPeriodicNoteAt: vi.fn(),
}));

function fakeEvents() {
  const handlers = new Map<string, Set<(payload: never) => void>>();
  const events: CalendarEventsLike = {
    on: (topic: string, listener: (payload: never) => void) => {
      let set = handlers.get(topic);
      if (!set) handlers.set(topic, (set = new Set()));
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  } as unknown as CalendarEventsLike;
  const emit = (topic: string, payload: unknown) => {
    for (const handler of handlers.get(topic) ?? []) {
      handler(payload as never);
    }
  };
  return { events, emit };
}

const batch = (paths: string[]) => ({
  generation: 1,
  revision: 2,
  truncated: false,
  needsTreeRefresh: true,
  needsLinkRefresh: false,
  paths: new Set(paths),
});

describe("useCalendar freshness", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    vi.mocked(hostCall).mockResolvedValue({
      "2026-12-15": { exists: true, word_count: 42, unfinished_tasks: 1 },
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("loads activity on mount and exposes the day map", async () => {
    const { events } = fakeEvents();
    const { result } = renderHook(() =>
      useCalendar(vi.fn(), { events, visible: true }),
    );

    await waitFor(() => {
      expect(result.current.activityMap["2026-12-15"]?.word_count).toBe(42);
    });
    expect(hostCall).toHaveBeenCalledWith("calendar_activity", {
      parent: "Daily",
      date_format: "YYYY-MM-DD",
      year: expect.any(Number),
      month: expect.any(Number),
    });
  });

  it("refetches on a typed batch touching the daily folder", async () => {
    const { events, emit } = fakeEvents();
    renderHook(() => useCalendar(vi.fn(), { events, visible: true }));
    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(1));

    act(() => emit("vault:structure-changed", batch(["Daily/2026-12-15.md"])));

    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(2));
  });

  it("ignores batches outside the daily folder", async () => {
    const { events, emit } = fakeEvents();
    renderHook(() => useCalendar(vi.fn(), { events, visible: true }));
    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(1));

    act(() => emit("vault:changed", batch(["Projects/roadmap.md"])));
    // Past the 150 ms debounce, still exactly one pull.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(hostCall).toHaveBeenCalledTimes(1);
  });

  it("fetches nothing while hidden and pulls once on reveal", async () => {
    const { events, emit } = fakeEvents();
    const { rerender } = renderHook(
      ({ visible }: { visible: boolean }) =>
        useCalendar(vi.fn(), { events, visible }),
      { initialProps: { visible: true } },
    );
    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(1));

    rerender({ visible: false });
    act(() => emit("vault:changed", batch(["Daily/2026-12-15.md"])));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(hostCall).toHaveBeenCalledTimes(1);

    rerender({ visible: true });
    await waitFor(() => expect(hostCall).toHaveBeenCalledTimes(2));
  });
});
