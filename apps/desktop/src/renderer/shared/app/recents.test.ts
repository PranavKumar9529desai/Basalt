import { describe, expect, it, vi } from "vitest";

import { RecentsModel, DEFAULT_RECENT_QUOTAS, pruneRecentPaths, pushRecentPath } from "./recents";

describe("pushRecentPath", () => {
  it("pushes opened notes newest-first", () => {
    expect(pushRecentPath(["a.md"], "b.md")).toEqual(["b.md", "a.md"]);
  });

  it("moves a re-opened duplicate to the front", () => {
    expect(pushRecentPath(["a.md", "b.md", "c.md"], "b.md")).toEqual([
      "b.md",
      "a.md",
      "c.md",
    ]);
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
      pruneRecentPaths(["a.md", "gone.md", "b.md"], ["a.md", "b.md"]),
    ).toEqual(["a.md", "b.md"]);
  });

  it("keeps every entry when all files still exist", () => {
    const paths = ["a.md", "b.md"];
    expect(pruneRecentPaths(paths, paths)).toEqual(paths);
  });
});

describe("RecentsModel", () => {
  it("records opens newest-first and clears the list", () => {
    const recents = new RecentsModel();

    recents.pushRecent("a.md");
    recents.pushRecent("b.md");
    expect([...recents.paths]).toEqual(["b.md", "a.md"]);

    recents.clearRecents();
    expect([...recents.paths]).toEqual([]);
  });

  it("migrates persisted paths within the active vault root", () => {
    const recents = new RecentsModel();
    recents.setRecents(["/vault/a.md", "/other/b.md", "notes\\c.md"]);
    recents.normalizePathsForVault("/vault");
    expect([...recents.paths]).toEqual(["a.md", "notes/c.md"]);
  });

  it("notifies subscribers on mutation only", () => {
    const recents = new RecentsModel();
    const subscriber = vi.fn();
    const unsubscribe = recents.subscribe(subscriber);

    recents.pushRecent("note-1.md");
    expect(subscriber).toHaveBeenCalledTimes(1);
    recents.pushRecent("note-1.md");
    expect(subscriber).toHaveBeenCalledTimes(1);

    unsubscribe();
    recents.pushRecent("note-2.md");
    expect(subscriber).toHaveBeenCalledTimes(1);
  });

  it("removes a recent without disturbing LRU order", () => {
    const recents = new RecentsModel();
    recents.setRecents(["c.md", "b.md", "a.md"]);
    recents.removeRecent("b.md");
    expect([...recents.paths]).toEqual(["c.md", "a.md"]);
    recents.removeRecent("missing.md");
    expect([...recents.paths]).toEqual(["c.md", "a.md"]);
  });

  it("sets recents directly from snapshot", () => {
    const recents = new RecentsModel();
    recents.setRecents(["snap-1.md", "snap-2.md"]);
    expect([...recents.paths]).toEqual(["snap-1.md", "snap-2.md"]);
  });
});
