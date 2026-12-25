import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import type { DirectTransport } from "@workspace/platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bookmarkService from "./bookmarkService";
import { attachBookmarkService, createBookmarkService, detachBookmarkService } from "./bookmarkService";
import { useBookmarksStore } from "../store";
import { getBookmarksSnapshot } from "./bookmarkService";
import { bookmarkGroupCommandDeclarations } from "./commands";

const { hostCall, transport } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  const transport = {
    send: (endpoint: string, args?: Record<string, unknown>) =>
      hostCall(endpoint, args).then((value) => ({ ok: true, value })),
  } as unknown as DirectTransport;
  return { hostCall, transport };
});

const commandService = createCommandService();
const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

describe("bookmark group commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hostCall).mockResolvedValue([]);
    detachBookmarkService();
    attachBookmarkService(
      createBookmarkService({
        getVaultPath: () => null,
        getTransport: () => transport,
      }),
    );
    bookmarkService.resetBookmarks();
    useBookmarksStore.getState().reset();
    defineCommands(bookmarkGroupCommandDeclarations(), testCommandServices);
  });

  afterEach(() => {
    detachBookmarkService();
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
