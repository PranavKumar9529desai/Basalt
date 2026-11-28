import {
  commandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBookmarksStore } from "../store";
import type { BookmarkGroupItem } from "../types";
import { bookmarkGroupCommandDeclarations } from "./commands";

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

const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

function group(id: string): BookmarkGroupItem {
  return { id, type: "group", title: id, ctime: 1, items: [] };
}

describe("bookmark group commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBookmarksStore.setState({ items: [], collapsedGroups: {} });
    defineCommands(bookmarkGroupCommandDeclarations(), testCommandServices);
  });

  it("bookmarks:create-group adds a group and persists it to the backend", () => {
    expect(commandService.execute("bookmarks:create-group")).toBe(true);

    const items = useBookmarksStore.getState().items;
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("group");
    expect(items[0]?.title).toBe("New Group");
    expect(hostCall).toHaveBeenCalledWith("save_bookmarks", {
      data: {
        items: [expect.objectContaining({ type: "group", title: "New Group" })],
      },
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
});
