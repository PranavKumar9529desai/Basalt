import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FileMatch, FileResult } from "./types";

import { SupersededQueryError } from "./lib/searchApi";
import { createSearchController } from "./lib/searchController";
const useSearchStore = createSearchController();
import { installViewServices, type ViewServices } from "@workspace/views";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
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
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    suggestFiles: (args: {
      query: string;
      mode: "open" | "link";
      limit: number;
    }) =>
      hostCall("suggest", {
        query: args.query,
        mode: args.mode,
        limit: args.limit,
      }),
    queries: mockQueries(),
    getDirectTransport: () => ({
      send: async (endpoint: string, args?: Record<string, unknown>) => ({
        ok: true,
        value: await hostCall(endpoint, args),
      }),
      sendBinary: async (endpoint: string, args?: Record<string, unknown>) => ({
        ok: true,
        value: await hostCall(endpoint, args),
      }),
      sendBytes: async (endpoint: string, args?: Record<string, unknown>) => ({
        ok: true,
        value: await hostCall(endpoint, args),
      }),
      attachPort: () => undefined,
      shutdown: () => undefined,
      pendingCount: 0,
      droppedFrames: 0,
    }),
  };
});

const content = (path: string, title: string): FileMatch => ({
  path,
  title,
  leafKind: null,
  score: 1,
  matches: [
    {
      lineNumber: 1,
      text: "match line",
      highlights: [],
      contextBefore: [],
      contextAfter: [],
    },
  ],
});

const file = (path: string, title: string): FileResult => ({
  path,
  title,
  score: 1,
  indices: [],
  leafKind: null,
});

const initial = {
  isSearchOpen: false,
  searchQuery: "",
  searchResults: [] as FileMatch[],
  searchTotalHits: 0,
  isSearchLoading: false,
  searchSelectedIndex: 0,
  isSwitcherOpen: false,
  switcherQuery: "",
  switcherResults: [] as FileResult[],
};

describe("useSearchStore", () => {
  beforeEach(() => {
    installViewServices({
      directTransport: {
        send: async (endpoint: string, args?: Record<string, unknown>) => ({
          ok: true,
          value: await hostCall(endpoint, args),
        }),
        sendBinary: async (endpoint: string, args?: Record<string, unknown>) => ({
          ok: true,
          value: await hostCall(endpoint, args),
        }),
        sendBytes: async (endpoint: string, args?: Record<string, unknown>) => ({
          ok: true,
          value: await hostCall(endpoint, args),
        }),
        attachPort: () => undefined,
        shutdown: () => undefined,
        advanceGeneration: () => 0,
        adoptGeneration: () => {},
        snapshotGeneration: () => 0,
        pendingCount: 0,
        droppedFrames: 0,
      } as unknown as import("@workspace/platform").DirectTransport,
    } as unknown as ViewServices);
    useSearchStore.setState(initial);
    vi.mocked(hostCall).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  describe("search modal", () => {
    it("openSearch opens and resets all search state", () => {
      useSearchStore.setState({
        isSearchLoading: true,
        searchSelectedIndex: 3,
      });
      useSearchStore.getState().openSearch();
      expect(useSearchStore.getState().isSearchOpen).toBe(true);
      expect(useSearchStore.getState().searchQuery).toBe("");
      expect(useSearchStore.getState().searchResults).toEqual([]);
      expect(useSearchStore.getState().searchSelectedIndex).toBe(0);
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
    });

    it("closeSearch only flips the open flag", () => {
      useSearchStore.getState().openSearch();
      useSearchStore.getState().closeSearch();
      expect(useSearchStore.getState().isSearchOpen).toBe(false);
    });

    it("setSearchQuery updates the query and resets the selected index", () => {
      useSearchStore.setState({ searchSelectedIndex: 4 });
      useSearchStore.getState().setSearchQuery("hello");
      expect(useSearchStore.getState().searchQuery).toBe("hello");
      expect(useSearchStore.getState().searchSelectedIndex).toBe(0);
    });

    it("runSearch gates on empty/whitespace queries and never invokes", async () => {
      await useSearchStore.getState().runSearch("   ");
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
      expect(useSearchStore.getState().searchResults).toEqual([]);
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
    });

    it("runSearch invokes search_content with limit 20 and stores results", async () => {
      vi.mocked(hostCall).mockResolvedValue({
        files: [content("a.md", "A")],
        totalHits: 5,
      });
      await useSearchStore.getState().runSearch("needle");
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("search_content", {
        query: "needle",
        limit: 20,
        options: {},
        channel: "overlay",
      });
      expect(useSearchStore.getState().searchResults).toEqual([
        content("a.md", "A"),
      ]);
      expect(useSearchStore.getState().searchTotalHits).toBe(5);
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
    });

    it("runSearch clears the loading flag and keeps results on error", async () => {
      useSearchStore.setState({
        searchResults: [content("old.md", "Old")],
      });
      vi.mocked(hostCall).mockRejectedValue(new Error("boom"));
      await useSearchStore.getState().runSearch("old");
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
      expect(useSearchStore.getState().searchError).toBe(
        "Search failed. Try again.",
      );
      expect(useSearchStore.getState().searchResults).toEqual([
        content("old.md", "Old"),
      ]);
    });

    it("drops a superseded outcome with the guard still current, settling loading without an error", async () => {
      vi.mocked(hostCall).mockRejectedValue(
        new SupersededQueryError("search_content", "superseded elsewhere"),
      );
      await useSearchStore.getState().runSearch("needle");
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
      expect(useSearchStore.getState().searchError).toBeNull();
    });

    it("drops a superseded preview outcome with the guard still current, settling loading without an error", async () => {
      useSearchStore.setState({
        previewCache: {},
        previewPath: null,
        previewText: null,
        previewError: null,
      });
      vi.mocked(hostCall).mockRejectedValue(
        new SupersededQueryError("open_note", "superseded elsewhere"),
      );
      await useSearchStore.getState().loadPreview("a.md");
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
      expect(useSearchStore.getState().previewError).toBeNull();
    });

    it("still flashes a preview error on a genuine preview failure", async () => {
      useSearchStore.setState({
        previewCache: {},
        previewPath: null,
        previewText: null,
        previewError: null,
      });
      vi.mocked(hostCall).mockRejectedValue(new Error("boom"));
      await useSearchStore.getState().loadPreview("a.md");
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
      expect(useSearchStore.getState().previewError).toBe(
        "Preview unavailable.",
      );
    });

    it("searchSelectNext is a no-op with no results", () => {
      useSearchStore.getState().searchSelectNext();
      expect(useSearchStore.getState().searchSelectedIndex).toBe(0);
    });

    it("searchSelectNext wraps to the first result at the last", () => {
      useSearchStore.setState({
        searchResults: [
          content("a", "A"),
          content("b", "B"),
          content("c", "C"),
        ],
        searchSelectedIndex: 1,
      });
      useSearchStore.getState().searchSelectNext();
      expect(useSearchStore.getState().searchSelectedIndex).toBe(2);
      useSearchStore.getState().searchSelectNext();
      expect(useSearchStore.getState().searchSelectedIndex).toBe(0);
    });

    it("searchSelectPrev wraps to the last result at the first", () => {
      useSearchStore.setState({
        searchResults: [
          content("a", "A"),
          content("b", "B"),
          content("c", "C"),
        ],
        searchSelectedIndex: 0,
      });
      useSearchStore.getState().searchSelectPrev();
      expect(useSearchStore.getState().searchSelectedIndex).toBe(2);
      useSearchStore.getState().searchSelectPrev();
      expect(useSearchStore.getState().searchSelectedIndex).toBe(1);
    });

    it("loadPreview fetches text on first call and uses in-memory cache on subsequent calls", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce("# Note Content");
      await useSearchStore.getState().loadPreview("test.md");

      expect(useSearchStore.getState().previewPath).toBe("test.md");
      expect(useSearchStore.getState().previewText).toBe("# Note Content");
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("open_note", {
        path: "test.md",
      });

      // Second call for the same path should return from cache synchronously without invoking open_note again
      await useSearchStore.getState().loadPreview("test.md");
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
      expect(useSearchStore.getState().previewText).toBe("# Note Content");
    });

    it("renders the preview for two consecutive selections", async () => {
      vi.mocked(hostCall)
        .mockResolvedValueOnce("# A")
        .mockResolvedValueOnce("# B");
      await useSearchStore.getState().loadPreview("a.md");
      expect(useSearchStore.getState().previewText).toBe("# A");
      await useSearchStore.getState().loadPreview("b.md");
      expect(useSearchStore.getState().previewText).toBe("# B");
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
    });

    it("re-arms the selected match when the guard is invalidated mid-load", async () => {
      let resolveCall: (value: unknown) => void = () => {};
      vi.mocked(hostCall)
        .mockImplementationOnce(
          () =>
            new Promise<unknown>((resolve) => {
              resolveCall = resolve;
            }),
        )
        .mockResolvedValueOnce("# A");
      useSearchStore.setState({
        isSearchOpen: true,
        searchResults: [content("a.md", "A")],
        searchSelectedIndex: 0,
        previewPath: null,
        previewText: null,
        previewCache: {},
      });

      const load = useSearchStore.getState().loadPreview("a.md");
      // A vault/open event advances the guard while open_note is in flight,
      // then the same match is selected again by the incoming results.
      useSearchStore.getState().openSearch();
      useSearchStore.setState({
        searchResults: [content("a.md", "A")],
        searchSelectedIndex: 0,
      });
      resolveCall("# A");
      await load;

      await vi.waitFor(() =>
        expect(useSearchStore.getState().previewText).toBe("# A"),
      );
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
    });

    it("does not retry a superseded preview once the modal is closed", async () => {
      let resolveCall: (value: unknown) => void = () => {};
      vi.mocked(hostCall).mockImplementationOnce(
        () =>
          new Promise<unknown>((resolve) => {
            resolveCall = resolve;
          }),
      );
      useSearchStore.setState({
        isSearchOpen: true,
        searchResults: [content("a.md", "A")],
        previewPath: null,
        previewText: null,
        previewCache: {},
      });

      const load = useSearchStore.getState().loadPreview("a.md");
      useSearchStore.getState().closeSearch();
      resolveCall("# A");
      await load;

      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
      expect(useSearchStore.getState().previewText).toBeNull();
    });
  });

  describe("quick switcher", () => {
    it("openSwitcher opens, resets, and preloads files via search_files", async () => {
      vi.mocked(hostCall).mockResolvedValue([file("f.md", "F")]);
      await act(async () => useSearchStore.getState().openSwitcher());
      expect(useSearchStore.getState().isSwitcherOpen).toBe(true);
      expect(useSearchStore.getState().switcherQuery).toBe("");
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("suggest", {
        query: "",
        mode: "open",
        limit: 20,
      });
      expect(useSearchStore.getState().switcherResults).toEqual([
        file("f.md", "F"),
      ]);
    });

    it("closeSwitcher flips the open flag", () => {
      useSearchStore.setState({ isSwitcherOpen: true });
      useSearchStore.getState().closeSwitcher();
      expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
    });

    it("setSwitcherQuery updates the query", () => {
      useSearchStore.getState().setSwitcherQuery("foo");
      expect(useSearchStore.getState().switcherQuery).toBe("foo");
    });

    it("runSwitcher invokes search_files and stores the results", async () => {
      vi.mocked(hostCall).mockResolvedValue([
        file("a.md", "A"),
        file("b.md", "B"),
      ]);
      await useSearchStore.getState().runSwitcher("ab");
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("suggest", {
        query: "ab",
        mode: "open",
        limit: 20,
      });
      expect(useSearchStore.getState().switcherResults).toEqual([
        file("a.md", "A"),
        file("b.md", "B"),
      ]);
    });
    it("runSwitcher invokes search_files for single-character queries", async () => {
      vi.mocked(hostCall).mockResolvedValue([file("r.md", "Rust")]);
      await useSearchStore.getState().runSwitcher("r");
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("suggest", {
        query: "r",
        mode: "open",
        limit: 20,
      });
      expect(useSearchStore.getState().switcherResults).toEqual([
        file("r.md", "Rust"),
      ]);
    });

    it("runSwitcher keeps results on error", async () => {
      useSearchStore.setState({ switcherResults: [file("old.md", "Old")] });
      vi.mocked(hostCall).mockRejectedValue(new Error("boom"));
      await useSearchStore.getState().runSwitcher("old");
      expect(useSearchStore.getState().switcherResults).toEqual([
        file("old.md", "Old"),
      ]);
    });

  });

  describe("vault batch freshness", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      // The shared `initial` reset above does not cover dock/preview fields.
      useSearchStore.setState({
        dockSearchQuery: "",
        dockSearchResults: [],
        previewPath: null,
        previewText: null,
        previewCache: {},
        isSearchOpen: false,
        searchQuery: "",
        isSwitcherOpen: false,
      });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("re-runs the active dock query debounced on typed batches", async () => {
      useSearchStore.setState({ dockSearchQuery: "needle" });
      vi.mocked(hostCall).mockResolvedValue({
        files: [content("a.md", "A")],
        totalHits: 1,
      });

      useSearchStore.getState().applyVaultBatch({
        truncated: false,
        paths: ["a.md"],
      });
      useSearchStore.getState().applyVaultBatch({
        truncated: false,
        paths: ["b.md"],
      });
      // Debounced: nothing ran yet.
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(250);

      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(hostCall)).toHaveBeenCalledWith("search_content", {
        query: "needle",
        limit: 100,
        options: {},
        channel: "dock",
      });
      expect(useSearchStore.getState().dockSearchResults).toEqual([
        content("a.md", "A"),
      ]);
    });

    it("evicts changed preview paths and reloads the visible preview", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce("# v1");
      await useSearchStore.getState().loadPreview("a.md");
      expect(useSearchStore.getState().previewText).toBe("# v1");

      vi.mocked(hostCall).mockResolvedValueOnce("# v2");
      useSearchStore.getState().applyVaultBatch({
        truncated: false,
        paths: ["a.md"],
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(useSearchStore.getState().previewText).toBe("# v2");
      expect(useSearchStore.getState().previewCache).toEqual({
        "a.md": "# v2",
      });
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
    });

    it("keeps unrelated preview cache entries on a scoped batch", async () => {
      useSearchStore.setState({
        previewPath: "b.md",
        previewText: "bee",
        previewCache: { "a.md": "aye", "b.md": "bee" },
      });

      useSearchStore.getState().applyVaultBatch({
        truncated: false,
        changes: [{ path: "a.md" }],
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(useSearchStore.getState().previewCache).toEqual({
        "b.md": "bee",
      });
      expect(useSearchStore.getState().previewText).toBe("bee");
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
    });

    it("clears the whole preview cache and reloads on a truncated batch", async () => {
      useSearchStore.setState({
        previewPath: "a.md",
        previewText: "stale",
        previewCache: { "a.md": "stale", "b.md": "also stale" },
      });
      const byEndpoint = async (endpoint: string) =>
        endpoint === "open_note" ? "fresh" : [];
      vi.mocked(hostCall).mockImplementation(
        byEndpoint as typeof hostCall,
      );

      useSearchStore.getState().applyVaultBatch({
        truncated: true,
        paths: [],
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(useSearchStore.getState().previewText).toBe("fresh");
      expect(useSearchStore.getState().previewCache).toEqual({
        "a.md": "fresh",
      });
    });

    it("reset cancels a pending freshness flush", async () => {
      useSearchStore.setState({ dockSearchQuery: "needle" });
      useSearchStore.getState().applyVaultBatch({
        truncated: false,
        paths: ["a.md"],
      });
      useSearchStore.getState().reset();
      await vi.advanceTimersByTimeAsync(250);
      expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
    });
  });

  describe("reset", () => {
    it("clears modal, dock, switcher, and preview state but keeps picker prefs", () => {
      useSearchStore.setState({
        isSearchOpen: true,
        searchQuery: "needle",
        searchResults: [content("a.md", "A")],
        searchTotalHits: 7,
        isSearchLoading: true,
        searchError: "modal error",
        searchSelectedIndex: 2,
        previewPath: "a.md",
        previewText: "preview text",
        isPreviewLoading: true,
        previewError: "preview error",
        previewCache: { "a.md": "preview text" },
        dockSearchQuery: "dock needle",
        dockSearchResults: [content("b.md", "B")],
        dockSearchTotalHits: 3,
        isDockSearchLoading: true,
        dockSearchError: "dock error",
        isSwitcherOpen: true,
        switcherQuery: "switch",
        switcherResults: [file("c.md", "C")],
        isSwitcherLoading: true,
        switcherError: "switcher error",
        searchOptions: { caseSensitive: true },
        dockSortOrder: "name-asc",
        dockCollapseAll: true,
        dockShowMoreContext: true,
      });

      useSearchStore.getState().reset();

      const state = useSearchStore.getState();
      expect(state.isSearchOpen).toBe(false);
      expect(state.searchQuery).toBe("");
      expect(state.searchResults).toEqual([]);
      expect(state.searchTotalHits).toBe(0);
      expect(state.isSearchLoading).toBe(false);
      expect(state.searchError).toBeNull();
      expect(state.searchSelectedIndex).toBe(0);
      expect(state.previewPath).toBeNull();
      expect(state.previewText).toBeNull();
      expect(state.isPreviewLoading).toBe(false);
      expect(state.previewError).toBeNull();
      expect(state.previewCache).toEqual({});
      expect(state.dockSearchQuery).toBe("");
      expect(state.dockSearchResults).toEqual([]);
      expect(state.dockSearchTotalHits).toBe(0);
      expect(state.isDockSearchLoading).toBe(false);
      expect(state.dockSearchError).toBeNull();
      expect(state.isSwitcherOpen).toBe(false);
      expect(state.switcherQuery).toBe("");
      expect(state.switcherResults).toEqual([]);
      expect(state.isSwitcherLoading).toBe(false);
      expect(state.switcherError).toBeNull();
      expect(state.searchOptions).toEqual({ caseSensitive: true });
      expect(state.dockSortOrder).toBe("name-asc");
      expect(state.dockCollapseAll).toBe(true);
      expect(state.dockShowMoreContext).toBe(true);
    });

    it("drops an in-flight search response landing after reset", async () => {
      let resolveCall: (value: unknown) => void = () => {};
      vi.mocked(hostCall).mockImplementationOnce(
        () =>
          new Promise<unknown>((resolve) => {
            resolveCall = resolve;
          }),
      );

      const run = useSearchStore.getState().runSearch("needle");
      useSearchStore.getState().reset();
      resolveCall({ files: [content("a.md", "A")], totalHits: 1 });
      await run;

      expect(useSearchStore.getState().searchResults).toEqual([]);
      expect(useSearchStore.getState().searchTotalHits).toBe(0);
      expect(useSearchStore.getState().isSearchLoading).toBe(false);
    });

    it("drops an in-flight preview response landing after reset", async () => {
      let resolveCall: (value: unknown) => void = () => {};
      vi.mocked(hostCall).mockImplementationOnce(
        () =>
          new Promise<unknown>((resolve) => {
            resolveCall = resolve;
          }),
      );

      const load = useSearchStore.getState().loadPreview("a.md");
      useSearchStore.getState().reset();
      resolveCall("# Note");
      await load;

      expect(useSearchStore.getState().previewPath).toBeNull();
      expect(useSearchStore.getState().previewText).toBeNull();
      expect(useSearchStore.getState().previewCache).toEqual({});
      expect(useSearchStore.getState().isPreviewLoading).toBe(false);
    });

    it("clears the preview cache so the next load fetches again", async () => {
      vi.mocked(hostCall).mockResolvedValue("# Note");

      await useSearchStore.getState().loadPreview("a.md");
      expect(useSearchStore.getState().previewCache).toEqual({ "a.md": "# Note" });
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

      useSearchStore.getState().reset();
      expect(useSearchStore.getState().previewCache).toEqual({});

      await useSearchStore.getState().loadPreview("a.md");
      expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(2);
      expect(useSearchStore.getState().previewText).toBe("# Note");
    });
  });

});
