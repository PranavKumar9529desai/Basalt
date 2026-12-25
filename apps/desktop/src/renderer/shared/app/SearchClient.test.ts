import type { DirectTransport, TransportOutcome } from "@workspace/platform";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FileMatch, FileResult } from "../../features/search/types";
import { EventBus } from "./EventBus";
import { SearchClient } from "./SearchClient";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function match(path: string): FileMatch {
  return {
    path,
    title: path,
    leafKind: null,
    score: 1,
    matches: [
      {
        lineNumber: 1,
        text: "needle",
        highlights: [],
        contextBefore: [],
        contextAfter: [],
      },
    ],
  };
}

function result(path: string): FileResult {
  return { path, title: path, score: 1, indices: [], leafKind: null };
}

function success<T>(value: T): TransportOutcome<T> {
  return { ok: true, value };
}

function transportFrom(
  send: (
    endpoint: string,
    args?: Record<string, unknown>,
  ) => Promise<TransportOutcome<unknown>>,
): DirectTransport {
  return {
    send,
    sendBinary: async () => success(new Uint8Array()),
    sendBytes: async () => success(undefined),
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as unknown as DirectTransport;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SearchClient", () => {
  it("keeps overlay and dock channels independent when queries overlap", async () => {
    const overlay = deferred<TransportOutcome<unknown>>();
    const dock = deferred<TransportOutcome<unknown>>();
    const send = vi.fn(
      (endpoint: string, args?: Record<string, unknown>) => {
        if (endpoint === "search_content" && args?.channel === "dock") {
          return dock.promise;
        }
        if (endpoint === "search_content" && args?.channel === "overlay") {
          return overlay.promise;
        }
        return Promise.resolve(success([]));
      },
    );
    const events = new EventBus();
    const client = new SearchClient(transportFrom(send), events);
    try {
      const overlayRun = client.getState().runSearch("alpha");
      const dockRun = client.getState().runDockSearch("beta");

      expect(send).toHaveBeenCalledWith("search_content", {
        query: "alpha",
        limit: 20,
        options: {},
        channel: "overlay",
      });
      expect(send).toHaveBeenCalledWith("search_content", {
        query: "beta",
        limit: 100,
        options: {},
        channel: "dock",
      });

      dock.resolve(success({ files: [match("dock.md")], totalHits: 1 }));
      await dockRun;
      expect(client.getState().dockSearchResults).toEqual([match("dock.md")]);
      expect(client.getState().searchResults).toEqual([]);

      overlay.resolve(success({ files: [match("overlay.md")], totalHits: 2 }));
      await overlayRun;
      expect(client.getState().searchResults).toEqual([match("overlay.md")]);
      expect(client.getState().searchTotalHits).toBe(2);
      expect(client.getState().dockSearchResults).toEqual([match("dock.md")]);
    } finally {
      client.dispose();
    }
  });

  it("drops a superseded overlay response without clobbering the newer query", async () => {
    const old = deferred<TransportOutcome<unknown>>();
    const fresh = deferred<TransportOutcome<unknown>>();
    const send = vi.fn(
      (_endpoint: string, args?: Record<string, unknown>) => {
        if (args?.query === "old") return old.promise;
        if (args?.query === "fresh") return fresh.promise;
        return Promise.resolve(success([]));
      },
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = new SearchClient(transportFrom(send), new EventBus());
    try {
      const oldRun = client.getState().runSearch("old");
      const freshRun = client.getState().runSearch("fresh");
      fresh.resolve(success({ files: [match("fresh.md")], totalHits: 1 }));
      await freshRun;
      old.resolve({
        ok: false,
        error: {
          code: "superseded",
          endpoint: "search_content",
          message: "superseded search_content query",
        },
      });
      await oldRun;

      expect(client.getState().searchResults).toEqual([match("fresh.md")]);
      expect(client.getState().isSearchLoading).toBe(false);
      expect(client.getState().searchError).toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      client.dispose();
    }
  });

  it("fences quick-switcher results with the channel sequence guard", async () => {
    const first = deferred<TransportOutcome<unknown>>();
    const second = deferred<TransportOutcome<unknown>>();
    const send = vi.fn(
      (endpoint: string, args?: Record<string, unknown>) => {
        if (endpoint !== "suggest") return Promise.resolve(success([]));
        return args?.query === "a" ? first.promise : second.promise;
      },
    );
    const client = new SearchClient(transportFrom(send), new EventBus());
    try {
      const firstRun = client.getState().runSwitcher("a");
      const secondRun = client.getState().runSwitcher("ab");
      second.resolve(success([result("ab.md")]));
      await secondRun;
      first.resolve(success([result("a.md")]));
      await firstRun;

      expect(client.getState().switcherResults).toEqual([result("ab.md")]);
      expect(client.getState().isSwitcherLoading).toBe(false);
    } finally {
      client.dispose();
    }
  });

  it("resets on vault:reset and drops in-flight overlay/dock/preview results", async () => {
    const overlay = deferred<TransportOutcome<unknown>>();
    const dock = deferred<TransportOutcome<unknown>>();
    const preview = deferred<TransportOutcome<unknown>>();
    const send = vi.fn(
      (endpoint: string, args?: Record<string, unknown>) => {
        if (endpoint === "open_note") return preview.promise;
        if (endpoint !== "search_content") return Promise.resolve(success([]));
        return args?.channel === "dock" ? dock.promise : overlay.promise;
      },
    );
    const events = new EventBus();
    const client = new SearchClient(transportFrom(send), events);
    try {
      client.setState({
        isSearchOpen: true,
        searchQuery: "old",
        dockSearchQuery: "old dock",
      });
      const overlayRun = client.getState().runSearch("old");
      const dockRun = client.getState().runDockSearch("old dock");
      const previewRun = client.getState().loadPreview("old.md");

      events.emit("vault:reset", {
        ingressEpoch: 2,
        generation: null,
        reason: "vault-switch",
      });

      expect(client.getState().isSearchOpen).toBe(false);
      expect(client.getState().searchQuery).toBe("");
      expect(client.getState().dockSearchQuery).toBe("");

      overlay.resolve(success({ files: [match("stale.md")], totalHits: 1 }));
      dock.resolve(success({ files: [match("stale-dock.md")], totalHits: 1 }));
      preview.resolve(success("stale preview"));
      await Promise.all([overlayRun, dockRun, previewRun]);

      expect(client.getState().searchResults).toEqual([]);
      expect(client.getState().dockSearchResults).toEqual([]);
      expect(client.getState().previewPath).toBeNull();
      expect(client.getState().previewText).toBeNull();
      expect(client.getState().isSearchLoading).toBe(false);
      expect(client.getState().isDockSearchLoading).toBe(false);
      expect(client.getState().isPreviewLoading).toBe(false);
    } finally {
      client.dispose();
    }
  });

  it("unsubscribes on dispose and fences late results", async () => {
    const pending = deferred<TransportOutcome<unknown>>();
    const events = new EventBus();
    const send = vi.fn(() => pending.promise);
    const client = new SearchClient(transportFrom(send), events);
    expect(events.listenerCount()).toBe(1);

    const run = client.getState().runSearch("late");
    client.dispose();
    client.dispose();

    expect(events.listenerCount()).toBe(0);
    pending.resolve(success({ files: [match("late.md")], totalHits: 1 }));
    await run;
    expect(client.getState().searchResults).toEqual([]);

    client.setState({ searchQuery: "ignored" });
    expect(client.getState().searchQuery).toBe("");
  });
});
