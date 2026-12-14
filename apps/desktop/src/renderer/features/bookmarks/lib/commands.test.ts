import {
  commandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as bookmarkService from "./bookmarkService";
import { useBookmarksStore } from "../store";
import { getBookmarksSnapshot } from "./bookmarkService";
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

describe("bookmark group commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hostCall).mockResolvedValue([]);
    bookmarkService.resetBookmarks();
    useBookmarksStore.getState().reset();
    defineCommands(bookmarkGroupCommandDeclarations(), testCommandServices);
  });

  it("bookmarks:create-group adds a group and persists it to the backend", async () => {
    expect(commandService.execute("bookmarks:create-group")).toBe(true);
    await vi.waitFor(() => {
      expect(hostCall).toHaveBeenCalledWith("save_bookmarks", {
        data: {
          items: [
            expect.objectContaining({ type: "group", title: "New Group" }),
          ],
        },
      });
    });
    const items = getBookmarksSnapshot();
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("group");
    expect(items[0]?.title).toBe("New Group");
  });

  it("bookmarks:collapse-all pulls groups and collapses every one", async () => {
    vi.mocked(hostCall).mockImplementation(async (endpoint) => {
      if (endpoint === "load_bookmarks") {
        return {
          items: [
            { id: "g1", type: "group", title: "g1", ctime: 1, items: [] },
            { id: "g2", type: "group", title: "g2", ctime: 1, items: [] },
          ],
        };
      }
      return [];
    });

    expect(commandService.execute("bookmarks:collapse-all")).toBe(true);
    await vi.waitFor(() => {
      expect(useBookmarksStore.getState().collapsedGroups).toEqual({
        g1: true,
        g2: true,
      });
    });

    expect(commandService.execute("bookmarks:expand-all")).toBe(true);
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });
});
