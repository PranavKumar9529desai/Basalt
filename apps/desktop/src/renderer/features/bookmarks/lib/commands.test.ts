import { commandService } from "@workspace/commands";
import { invoke } from "@workspace/platform";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "../store";
import type { BookmarkGroupItem } from "../types";
import { registerBookmarksCommands } from "./commands";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

function group(id: string): BookmarkGroupItem {
  return { id, type: "group", title: id, ctime: 1, items: [] };
}

describe("bookmark group commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBookmarksStore.setState({ items: [], collapsedGroups: {} });
    registerBookmarksCommands();
  });

  it("bookmarks:create-group adds a group and persists it to the backend", () => {
    expect(commandService.execute("bookmarks:create-group")).toBe(true);

    const items = useBookmarksStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("group");
    expect(items[0]?.title).toBe("New Group");
    expect(invoke).toHaveBeenCalledWith("save_bookmarks", {
      data: { items: [expect.objectContaining({ type: "group", title: "New Group" })] },
    });
  });

  it("bookmarks:collapse-all and bookmarks:expand-all toggle every group", () => {
    useBookmarksStore.setState({ items: [group("g1"), group("g2")] });

    commandService.execute("bookmarks:collapse-all");
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({
      g1: true,
      g2: true,
    });

    commandService.execute("bookmarks:expand-all");
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });

  it("shows a metadata icon for every bookmark group command", () => {
    const ids = [
      "bookmarks:create-group",
      "bookmarks:collapse-all",
      "bookmarks:expand-all",
    ];
    for (const id of ids) {
      const command = commandService
        .getAllCommands()
        .find((candidate) => candidate.id === id);
      expect(command, `missing registered command ${id}`).toBeDefined();
      expect(command?.name).not.toBe(id);
      expect(command?.icon).toBeDefined();
    }
  });
});
