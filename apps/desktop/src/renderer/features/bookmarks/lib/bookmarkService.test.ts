import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addBookmark,
  createGroup,
  getBookmarksSnapshot,
  isPathBookmarked,
  loadBookmarks,
  renameBookmark,
  resetBookmarks,
  subscribeBookmarks,
  toggleBookmarkPath,
} from "./bookmarkService";
import * as persistence from "./persistence";
import type { BookmarkItem } from "../types";

vi.mock("./persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

const { vaultPathRef } = vi.hoisted(() => ({
  vaultPathRef: { current: "/vault-a" as string | null },
}));

vi.mock("@workspace/views", () => ({
  getViewServices: () => ({ vaultPath: vaultPathRef.current }),
  getViewTransport: () => ({}),
}));

const file = (id: string, path: string, title?: string): BookmarkItem => ({
  id,
  type: "file",
  path,
  title,
  ctime: 1,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("bookmarkService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vaultPathRef.current = "/vault-a";
    resetBookmarks();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
  });

  it("publishes loaded items to subscribers and the snapshot", async () => {
    const items = [file("f1", "notes/a.md")];
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(items);
    const seen: BookmarkItem[][] = [];
    const off = subscribeBookmarks((next) => seen.push(next));

    const loaded = await loadBookmarks();

    expect(loaded).toEqual(items);
    expect(getBookmarksSnapshot()).toEqual(items);
    expect(seen).toContainEqual(items);
    expect(isPathBookmarked("notes/a.md")).toBe(true);
    off();
  });

  it("adds a bookmark by pulling fresh items and saving the result", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md"),
    ]);

    await addBookmark({ type: "file", path: "notes/b.md", title: "B" });

    const saved = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls[0]?.[0];
    expect(saved).toHaveLength(2);
    expect(saved?.[1]).toMatchObject({ type: "file", path: "notes/b.md" });
    expect(getBookmarksSnapshot()).toEqual(saved);
  });

  it("creates a group inside the pulled tree and returns its id", async () => {
    const groupId = await createGroup("Work");
    const saved = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls[0]?.[0];
    expect(saved).toHaveLength(1);
    expect(saved?.[0]).toMatchObject({
      id: groupId,
      type: "group",
      title: "Work",
      items: [],
    });
  });

  it("renames and toggles against the pulled tree", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "Old"),
    ]);

    await renameBookmark("f1", "New");
    expect(
      vi.mocked(persistence.saveBookmarksToBackend).mock.calls[0]?.[0]?.[0]
        ?.title,
    ).toBe("New");

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "New"),
    ]);
    await toggleBookmarkPath("notes/a.md", "file");
    const lastSave = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls.at(-1)?.[0];
    expect(lastSave).toEqual([]);
    expect(isPathBookmarked("notes/a.md")).toBe(false);
  });

  it("discards a load that settles after a vault reset", async () => {
    const pending = deferred<BookmarkItem[]>();
    vi.mocked(persistence.loadBookmarksFromBackend).mockReturnValue(
      pending.promise,
    );

    const pull = loadBookmarks();
    resetBookmarks();
    pending.resolve([file("old", "old-vault.md")]);
    await pull;

    expect(getBookmarksSnapshot()).toEqual([]);
  });

  it("aborts the save when the vault changes during a mutation load", async () => {
    const pending = deferred<BookmarkItem[]>();
    vi.mocked(persistence.loadBookmarksFromBackend).mockReturnValue(
      pending.promise,
    );

    const mutation = addBookmark({ type: "file", path: "notes/x.md" });
    vaultPathRef.current = "/vault-b";
    pending.resolve([file("seed", "seed.md")]);
    await mutation;

    expect(persistence.saveBookmarksToBackend).not.toHaveBeenCalled();
    expect(getBookmarksSnapshot()).toEqual([]);
  });

  it("returns a stable empty snapshot on vault mismatch (no useSyncExternalStore loop)", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md"),
    ]);
    await loadBookmarks();
    vaultPathRef.current = "/vault-b";
    const first = getBookmarksSnapshot();
    expect(first).toEqual([]);
    expect(getBookmarksSnapshot()).toBe(first);
  });

  it("keeps the previous snapshot when a pull fails", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend)
      .mockResolvedValueOnce([file("f1", "notes/a.md")])
      .mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await loadBookmarks();
    const loaded = await loadBookmarks();

    expect(loaded).toEqual([file("f1", "notes/a.md")]);
    expect(getBookmarksSnapshot()).toEqual([file("f1", "notes/a.md")]);
  });
});
