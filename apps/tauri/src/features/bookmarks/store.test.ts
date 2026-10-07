import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "./store";
import * as persistence from "./lib/persistence";

vi.mock("./lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

describe("useBookmarksStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBookmarksStore.setState({
      items: [],
      isLoading: false,
      error: null,
      collapsedGroups: {},
    });
  });

  it("loads bookmarks from backend", async () => {
    const mockItems = [
      { id: "1", type: "file" as const, path: "Note 1.md", ctime: 1000 },
      { id: "2", type: "search" as const, query: "tag:#todo", ctime: 2000 },
    ];
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(mockItems);

    await useBookmarksStore.getState().loadBookmarks();

    expect(useBookmarksStore.getState().items).toEqual(mockItems);
    expect(useBookmarksStore.getState().isLoading).toBe(false);
  });

  it("adds a file bookmark and saves to backend", async () => {
    await useBookmarksStore.getState().addBookmark({
      type: "file",
      path: "Projects/Roadmap.md",
      title: "Roadmap 2026",
    });

    const items = useBookmarksStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("file");
    expect((items[0] as { path: string }).path).toBe("Projects/Roadmap.md");
    expect(items[0]?.title).toBe("Roadmap 2026");
    expect(persistence.saveBookmarksToBackend).toHaveBeenCalledWith(items);
  });

  it("creates a group and adds items inside it", async () => {
    await useBookmarksStore.getState().createGroup("Work");
    let items = useBookmarksStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("group");
    const groupId = items[0]!.id;

    await useBookmarksStore.getState().addBookmark(
      { type: "file", path: "Work/Tasks.md" },
      groupId,
    );

    items = useBookmarksStore.getState().items;
    const group = items[0];
    if (group?.type === "group") {
      expect(group.items).toHaveLength(1);
      expect((group.items[0] as { path: string }).path).toBe("Work/Tasks.md");
    }
  });

  it("removes a bookmark", async () => {
    await useBookmarksStore.getState().addBookmark({
      type: "file",
      path: "Note.md",
    });
    const id = useBookmarksStore.getState().items[0]!.id;

    await useBookmarksStore.getState().removeBookmark(id);
    expect(useBookmarksStore.getState().items).toHaveLength(0);
    expect(persistence.saveBookmarksToBackend).toHaveBeenCalled();
  });

  it("renames a bookmark", async () => {
    await useBookmarksStore.getState().addBookmark({
      type: "file",
      path: "Note.md",
      title: "Old Title",
    });
    const id = useBookmarksStore.getState().items[0]!.id;

    await useBookmarksStore.getState().renameBookmark(id, "New Title");
    expect(useBookmarksStore.getState().items[0]?.title).toBe("New Title");
  });

  it("checks if a path is bookmarked and toggles it", async () => {
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(false);

    await useBookmarksStore.getState().toggleBookmarkPath("Doc.md", "file");
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(true);

    await useBookmarksStore.getState().toggleBookmarkPath("Doc.md", "file");
    expect(useBookmarksStore.getState().isPathBookmarked("Doc.md")).toBe(false);
  });

  it("collapses and expands all groups", async () => {
    await useBookmarksStore.getState().createGroup("G1");
    await useBookmarksStore.getState().createGroup("G2");

    useBookmarksStore.getState().collapseAllGroups();
    const collapsed = useBookmarksStore.getState().collapsedGroups;
    const groupIds = useBookmarksStore.getState().items.map((i) => i.id);
    expect(collapsed[groupIds[0]!]).toBe(true);
    expect(collapsed[groupIds[1]!]).toBe(true);

    useBookmarksStore.getState().expandAllGroups();
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });
});
