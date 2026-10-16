import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_RECENT_QUOTAS,
  pruneRecentPaths,
  pushRecentPath,
  setRecentsPersistHandler,
  useRecentsStore,
} from "./recents";

describe("pushRecentPath", () => {
  it("pushes opened notes newest-first", () => {
    expect(pushRecentPath(["a.md"], "b.md")).toEqual(["b.md", "a.md"]);
  });

  it("moves a re-opened duplicate to the front", () => {
    expect(
      pushRecentPath(["a.md", "b.md", "c.md"], "b.md"),
    ).toEqual(["b.md", "a.md", "c.md"]);
  });

  it("bounds the list at the LRU maximum", () => {
    const full = Array.from(
      { length: DEFAULT_RECENT_QUOTAS.md },
      (_, i) => `${i}.md`,
    );
    const next = pushRecentPath(full, "new.md");
    expect(next).toHaveLength(DEFAULT_RECENT_QUOTAS.md);
    expect(next[0]).toBe("new.md");
    expect(next).not.toContain(`${DEFAULT_RECENT_QUOTAS.md - 1}.md`);
  });
});

describe("pruneRecentPaths", () => {
  it("drops notes that no longer exist", () => {
    expect(
      pruneRecentPaths(
        ["a.md", "gone.md", "b.md"],
        ["a.md", "b.md"],
      ),
    ).toEqual(["a.md", "b.md"]);
  });

  it("keeps every entry when all files still exist", () => {
    const paths = ["a.md", "b.md"];
    expect(pruneRecentPaths(paths, paths)).toEqual(paths);
  });
});

describe("useRecentsStore", () => {
  it("records opens newest-first and clears the list", () => {
    useRecentsStore.setState({ paths: [] });

    useRecentsStore.getState().pushRecent("a.md");
    useRecentsStore.getState().pushRecent("b.md");

    expect(useRecentsStore.getState().paths).toEqual([
      "b.md",
      "a.md",
    ]);

    useRecentsStore.getState().clearRecents();
    expect(useRecentsStore.getState().paths).toEqual([]);
  });
  it("migrates persisted paths within the active vault root", () => {
    useRecentsStore.setState({
      paths: ["/vault/a.md", "/other/b.md", "notes\\c.md"],
    });
    useRecentsStore.getState().normalizePathsForVault("/vault");
    expect(useRecentsStore.getState().paths).toEqual(["a.md", "notes/c.md"]);
  });
  it("invokes setRecentsPersistHandler on mutations", () => {
    const handler = vi.fn();
    setRecentsPersistHandler(handler);
    useRecentsStore.setState({ paths: [] });

    useRecentsStore.getState().pushRecent("note-1.md");
    expect(handler).toHaveBeenCalledWith(["note-1.md"]);

    useRecentsStore.getState().clearRecents();
    expect(handler).toHaveBeenCalledWith([]);

    setRecentsPersistHandler(null);
  });
  it("sets recents directly from snapshot", () => {
    useRecentsStore.getState().setRecents(["snap-1.md", "snap-2.md"]);
    expect(useRecentsStore.getState().paths).toEqual(["snap-1.md", "snap-2.md"]);
  });
});
