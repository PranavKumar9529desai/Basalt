import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FileMatch, FileResult } from "./types";

import { useSearchStore } from "./store";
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
  switcherSelectedIndex: 0,
  switcherCanCreate: false,
};

describe("useSearchStore", () => {
  beforeEach(() => {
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
      expect(useSearchStore.getState().searchResults).toEqual([
        content("old.md", "Old"),
      ]);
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
  });

  describe("quick switcher", () => {
    it("openSwitcher opens, resets, and preloads files via search_files", async () => {
      vi.mocked(hostCall).mockResolvedValue([file("f.md", "F")]);
      await act(async () => useSearchStore.getState().openSwitcher());
      expect(useSearchStore.getState().isSwitcherOpen).toBe(true);
      expect(useSearchStore.getState().switcherQuery).toBe("");
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(0);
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

    it("runSwitcher invokes search_files and resets the selected index", async () => {
      useSearchStore.setState({ switcherSelectedIndex: 3 });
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
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(0);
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

    it("switcherSelectNext clamps at the last result", () => {
      useSearchStore.setState({
        switcherResults: [file("a", "A"), file("b", "B")],
        switcherSelectedIndex: 0,
      });
      useSearchStore.getState().switcherSelectNext();
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(1);
      useSearchStore.getState().switcherSelectNext();
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(1);
    });

    it("switcherSelectPrev clamps at 0", () => {
      useSearchStore.setState({
        switcherResults: [file("a", "A")],
        switcherSelectedIndex: 1,
      });
      useSearchStore.getState().switcherSelectPrev();
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(0);
    });
  });

  describe("switcher create row", () => {
    it("offers create when no existing file matches the query", () => {
      useSearchStore.setState({ switcherResults: [file("a.md", "Alpha")] });
      useSearchStore.getState().setSwitcherQuery("beta");
      expect(useSearchStore.getState().switcherCanCreate).toBe(true);
    });

    it("hides create when a file matches the query by display name", () => {
      useSearchStore.setState({
        switcherResults: [file("a/alpha.md", "Alpha")],
      });
      useSearchStore.getState().setSwitcherQuery("alpha");
      expect(useSearchStore.getState().switcherCanCreate).toBe(false);
    });

    it("hides create when a file matches the query by full basename", () => {
      useSearchStore.setState({
        switcherResults: [file("a/alpha.md", "Alpha")],
      });
      useSearchStore.getState().setSwitcherQuery("alpha.md");
      expect(useSearchStore.getState().switcherCanCreate).toBe(false);
    });

    it("never offers create for an empty or whitespace query", () => {
      useSearchStore.setState({ switcherResults: [file("a.md", "A")] });
      useSearchStore.getState().setSwitcherQuery("");
      useSearchStore.getState().setSwitcherQuery("   ");
      expect(useSearchStore.getState().switcherCanCreate).toBe(false);
    });

    it("runSwitcher recomputes canCreate from fresh results", async () => {
      useSearchStore.setState({ switcherResults: [file("a.md", "Alpha")] });
      useSearchStore.getState().setSwitcherQuery("alpha");
      expect(useSearchStore.getState().switcherCanCreate).toBe(true);
      vi.mocked(hostCall).mockResolvedValue([file("a/alpha.md", "Alpha")]);
      await useSearchStore.getState().runSwitcher("alpha");
      expect(useSearchStore.getState().switcherCanCreate).toBe(false);
    });

    it("selectNext clamps onto the create row at index results.length", () => {
      useSearchStore.setState({
        switcherResults: [file("a.md", "A"), file("b.md", "B")],
        switcherCanCreate: true,
      });
      useSearchStore.getState().switcherSelectNext(); // 0 → 1
      useSearchStore.getState().switcherSelectNext(); // 1 → 2 (create row)
      useSearchStore.getState().switcherSelectNext(); // stays on create row
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(2);
    });

    it("selectPrev walks back from the create row", () => {
      useSearchStore.setState({
        switcherResults: [file("a.md", "A")],
        switcherCanCreate: true,
        switcherSelectedIndex: 1,
      });
      useSearchStore.getState().switcherSelectPrev();
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(0);
    });

    it("selectNext without create still clamps at the last result", () => {
      useSearchStore.setState({
        switcherResults: [file("a.md", "A"), file("b.md", "B")],
        switcherCanCreate: false,
        switcherSelectedIndex: 1,
      });
      useSearchStore.getState().switcherSelectNext();
      expect(useSearchStore.getState().switcherSelectedIndex).toBe(1);
    });
  });
});
