import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import type { DirectTransport } from "@workspace/platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBookmarksPresentation, type BookmarksPresentation } from "../runtime";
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
  let bookmarks: BookmarksPresentation;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hostCall).mockResolvedValue([]);
    bookmarks = createBookmarksPresentation({
      getVaultPath: () => null,
      getTransport: () => transport,
    });
    defineCommands(
      bookmarkGroupCommandDeclarations(() => bookmarks),
      testCommandServices,
    );
  });

  afterEach(() => {
    bookmarks.dispose();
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
    const items = bookmarks.service.getSnapshot();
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
      expect(bookmarks.collapsed.getState().collapsedGroups).toEqual({
        g1: true,
        g2: true,
      });
    });

    expect(commandService.execute("bookmarks:expand-all")).toBe(true);
    expect(bookmarks.collapsed.getState().collapsedGroups).toEqual({});
  });
});
