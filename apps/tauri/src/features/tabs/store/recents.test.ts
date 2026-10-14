import { describe, expect, it } from "vitest";

import {
  DEFAULT_RECENT_QUOTAS,
  pruneRecentPaths,
  pushRecentPath,
  useRecentsStore,
} from "./recents";

describe("pushRecentPath", () => {
  it("pushes opened notes newest-first", () => {
    expect(pushRecentPath(["/vault/a.md"], "/vault/b.md")).toEqual([
      "/vault/b.md",
      "/vault/a.md",
    ]);
  });

  it("moves a re-opened duplicate to the front", () => {
    expect(
      pushRecentPath(
        ["/vault/a.md", "/vault/b.md", "/vault/c.md"],
        "/vault/b.md",
      ),
    ).toEqual(["/vault/b.md", "/vault/a.md", "/vault/c.md"]);
  });

  it("bounds the list at the LRU maximum", () => {
    const full = Array.from(
      { length: DEFAULT_RECENT_QUOTAS.md },
      (_, i) => `/vault/${i}.md`,
    );
    const next = pushRecentPath(full, "/vault/new.md");
    expect(next).toHaveLength(DEFAULT_RECENT_QUOTAS.md);
    expect(next[0]).toBe("/vault/new.md");
    expect(next).not.toContain(`/vault/${DEFAULT_RECENT_QUOTAS.md - 1}.md`);
  });
});

describe("pruneRecentPaths", () => {
  it("drops notes that no longer exist", () => {
    expect(
      pruneRecentPaths(
        ["/vault/a.md", "/vault/gone.md", "/vault/b.md"],
        ["/vault/a.md", "/vault/b.md"],
      ),
    ).toEqual(["/vault/a.md", "/vault/b.md"]);
  });

  it("keeps every entry when all files still exist", () => {
    const paths = ["/vault/a.md", "/vault/b.md"];
    expect(pruneRecentPaths(paths, paths)).toEqual(paths);
  });
});

describe("useRecentsStore", () => {
  it("records opens newest-first and clears the list", () => {
    useRecentsStore.setState({ paths: [] });

    useRecentsStore.getState().pushRecent("/vault/a.md");
    useRecentsStore.getState().pushRecent("/vault/b.md");

    expect(useRecentsStore.getState().paths).toEqual([
      "/vault/b.md",
      "/vault/a.md",
    ]);

    useRecentsStore.getState().clearRecents();
    expect(useRecentsStore.getState().paths).toEqual([]);
  });
});
