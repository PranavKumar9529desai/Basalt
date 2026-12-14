import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "./store";
import * as bookmarkService from "./lib/bookmarkService";
import * as persistence from "./lib/persistence";

vi.mock("./lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

describe("useBookmarksStore presentation state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
    bookmarkService.resetBookmarks();
    useBookmarksStore.getState().reset();
  });

  it("loads bookmarks into the published items projection", async () => {
    const mockItems = [
      { id: "1", type: "file" as const, path: "Note 1.md", ctime: 1000 },
      { id: "2", type: "search" as const, query: "tag:#todo", ctime: 2000 },
    ];
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(mockItems);

    await useBookmarksStore.getState().loadBookmarks();

    expect(useBookmarksStore.getState().items).toEqual(mockItems);
  });

  it("delegates addBookmark to the service pull-and-save path", async () => {
    await useBookmarksStore
      .getState()
      .addBookmark({ type: "file", path: "Projects/Roadmap.md", title: "Roadmap 2026" });

    const { items } = useBookmarksStore.getState();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: "file",
      path: "Projects/Roadmap.md",
      title: "Roadmap 2026",
    });
    expect(persistence.saveBookmarksToBackend).toHaveBeenCalledWith(items);
  });

  it("toggles collapse per group and clears it on reset", async () => {
    await useBookmarksStore.getState().createGroup("G1");
    const groupId = useBookmarksStore.getState().items[0]!.id;

    useBookmarksStore.getState().toggleGroupCollapse(groupId);
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({
      [groupId]: true,
    });

    useBookmarksStore.getState().toggleGroupCollapse(groupId);
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({
      [groupId]: false,
    });

    useBookmarksStore.getState().toggleGroupCollapse(groupId);
    useBookmarksStore.getState().reset();
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
    expect(useBookmarksStore.getState().items).toEqual([]);
  });

  it("collapses and expands all groups from the snapshot", async () => {
    let backend: ReturnType<typeof useBookmarksStore.getState>["items"] = [];
    vi.mocked(persistence.loadBookmarksFromBackend).mockImplementation(
      async () => backend,
    );
    vi.mocked(persistence.saveBookmarksToBackend).mockImplementation(
      async (items) => {
        backend = items;
      },
    );
    await useBookmarksStore.getState().createGroup("G1");
    await useBookmarksStore.getState().createGroup("G2");

    useBookmarksStore.getState().collapseAllGroups();
    const groupIds = useBookmarksStore.getState().items.map((i) => i.id);
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({
      [groupIds[0]!]: true,
      [groupIds[1]!]: true,
    });

    useBookmarksStore.getState().expandAllGroups();
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });

  it("checks the snapshot for a bookmarked path", async () => {
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(false);

    await useBookmarksStore.getState().toggleBookmarkPath("Doc.md", "file");
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(true);

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(
      useBookmarksStore.getState().items,
    );
    await useBookmarksStore.getState().toggleBookmarkPath("Doc.md", "file");
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(false);
  });
});
