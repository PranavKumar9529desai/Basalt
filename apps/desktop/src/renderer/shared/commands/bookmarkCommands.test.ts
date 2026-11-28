import { declareForTest } from "./testUtils";
import { commandService } from "@workspace/commands";

import { resolveIcon } from "@workspace/ui/components/icons";
import { viewRegistry } from "@workspace/views";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useBookmarksStore,
  type BookmarkGroupItem,
} from "../../features/bookmarks";
import { useSearchStore } from "../../features/search";
import { useTabsStore } from "../../features/tabs";
import { bookmarksCommandDeclarations } from "./bookmarkCommands";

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

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

viewRegistry.register({
  type: "markdown",
  name: "Note",
  icon: resolveIcon("note"),
  placement: "both",
  side: "left",
  component: () => null,
  extensions: [".md"],
  dataMode: "text",
});
viewRegistry.register({
  type: "file-explorer",
  name: "Files",
  placement: "both",
  side: "left",
  component: () => null,
  defaultOpen: false,
});

function group(id: string, title: string): BookmarkGroupItem {
  return { id, type: "group", title, ctime: 1, items: [] };
}

async function pickGroup(
  commandId: string,
  groupName: string,
  title = "My custom title",
): Promise<void> {
  const step = commandService.getPaletteStep(commandId);
  expect(step).toBeDefined();
  const options = await step!.loadItems();
  const target = options.find((option) => option.name === groupName);
  expect(target, `missing group option ${groupName}`).toBeDefined();
  const titleStep = await target!.onSelect("");
  expect(titleStep?.inputMode).toBe(true);
  const confirm = (await titleStep!.loadItems())[0]!;
  await confirm.onSelect(title);
}

describe("bookmark grouping commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hostCall).mockImplementation(async (command) => {
      if (command === "classify_entry") {
        return { document: null, content: "text" } as never;
      }
      return undefined as never;
    });
    useTabsStore.getState().reset();
    useBookmarksStore.setState({ items: [], collapsedGroups: {} });
    useSearchStore.setState({
      searchQuery: "",
      dockSearchQuery: "",
      isSearchOpen: false,
    });
    declareForTest(bookmarksCommandDeclarations());
  });

  it("hides context-dependent commands until their context exists", () => {
    expect(commandService.isAvailable("bookmarks:bookmark-active")).toBe(false);
    expect(commandService.isAvailable("bookmarks:bookmark-folder")).toBe(false);
    expect(commandService.isAvailable("bookmarks:remove-active")).toBe(false);

    useTabsStore.getState().openTab({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });

    expect(commandService.isAvailable("bookmarks:bookmark-active")).toBe(true);
    expect(commandService.isAvailable("bookmarks:bookmark-folder")).toBe(true);
    expect(commandService.isAvailable("bookmarks:remove-active")).toBe(false);
  });

  it("bookmarks the active note into the chosen group with a custom title", async () => {
    useTabsStore.getState().openTab({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    useBookmarksStore.setState({ items: [group("g1", "Work")] });

    await pickGroup("bookmarks:bookmark-active", "Work");

    const work = useBookmarksStore.getState().items[0];
    expect(work?.type).toBe("group");
    if (work?.type === "group") {
      expect(work.items).toHaveLength(1);
      expect(work.items[0]).toMatchObject({
        type: "file",
        path: "Projects/Roadmap.md",
        title: "My custom title",
      });
    }
    expect(hostCall).toHaveBeenCalledWith(
      "save_bookmarks",
      expect.objectContaining({
        data: expect.objectContaining({
          items: expect.arrayContaining([
            expect.objectContaining({ type: "group", title: "Work" }),
          ]),
        }),
      }),
    );
  });

  it("creates a target group in place and files the active note into it with a custom title", async () => {
    useTabsStore.getState().openTab({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });

    const step = commandService.getPaletteStep("bookmarks:bookmark-active");
    const options = await step!.loadItems();
    const create = options.find((option) => option.name === "Create new group");
    expect(create).toBeDefined();

    const nameStep = await create!.onSelect("");
    expect(nameStep?.inputMode).toBe(true);
    const createGroup = (await nameStep!.loadItems())[0]!;
    const titleStep = await createGroup.onSelect("Work");
    expect(titleStep?.inputMode).toBe(true);

    const confirm = (await titleStep!.loadItems())[0]!;
    await confirm.onSelect("Roadmap note");

    const work = useBookmarksStore
      .getState()
      .items.find((item) => item.type === "group" && item.title === "Work");
    expect(work?.type).toBe("group");
    if (work?.type === "group") {
      expect(work.items).toHaveLength(1);
      expect(work.items[0]).toMatchObject({
        type: "file",
        path: "Projects/Roadmap.md",
        title: "Roadmap note",
      });
    }
  });

  it("bookmarks the active note's folder and active search at the root with default titles", async () => {
    useTabsStore.getState().openTab({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    await pickGroup("bookmarks:bookmark-folder", "Bookmarks root", "");
    expect(useBookmarksStore.getState().items[0]).toMatchObject({
      type: "folder",
      path: "Projects",
    });
    expect(useBookmarksStore.getState().items[0]?.title).toBeUndefined();

    useTabsStore.getState().reset();
    useSearchStore.setState({ searchQuery: "tag:#todo" });
    await pickGroup("bookmarks:bookmark-search", "Bookmarks root", "");
    expect(useBookmarksStore.getState().items[1]).toMatchObject({
      type: "search",
      query: "tag:#todo",
    });
  });

  it("opens a bookmarked note, search and folder through the palette picker", async () => {
    useBookmarksStore.setState({
      items: [
        { id: "f1", type: "file", path: "Roadmap.md", ctime: 1 },
        { id: "s1", type: "search", query: "tag:#todo", ctime: 2 },
        { id: "d1", type: "folder", path: "Projects", ctime: 3 },
      ],
    });

    const step = commandService.getPaletteStep("bookmarks:open");
    expect(step).toBeDefined();
    const options = await step!.loadItems();

    await options.find((option) => option.id === "f1")!.onSelect("");
    await vi.waitFor(() => {
      const state = useTabsStore.getState();
      const active = Object.values(state.tabs).find(
        (tab) => tab.path === "Roadmap.md",
      );
      expect(active).toBeDefined();
    });

    await options.find((option) => option.id === "s1")!.onSelect("");
    expect(useSearchStore.getState().searchQuery).toBe("tag:#todo");
    expect(useSearchStore.getState().isSearchOpen).toBe(true);

    await options.find((option) => option.id === "d1")!.onSelect("");
    expect(useTabsStore.getState().docks.left?.collapsed).toBe(false);
  });

  it("removes only the bookmark for the active note", async () => {
    const tabId = useTabsStore.getState().openTab({
      path: "Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    expect(commandService.execute("bookmarks:remove-active")).toBe(false);

    await useBookmarksStore
      .getState()
      .addBookmark({ type: "file", path: "Roadmap.md" });
    await useBookmarksStore
      .getState()
      .addBookmark({ type: "file", path: "Other.md" });

    expect(commandService.execute("bookmarks:remove-active")).toBe(true);
    const paths = useBookmarksStore
      .getState()
      .items.map((item) => ("path" in item ? item.path : ""));
    expect(paths).toEqual(["Other.md"]);
    expect(useBookmarksStore.getState().isPathBookmarked("Roadmap.md")).toBe(
      false,
    );
    expect(tabId).toBeTruthy();
  });
});
