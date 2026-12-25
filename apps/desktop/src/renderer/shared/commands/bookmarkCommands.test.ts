import { declareForTest } from "./testUtils";
import { commandService } from "@workspace/commands/pure";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views/contracts";
import {
  addBookmark,
  getBookmarksSnapshot,
  isPathBookmarked,
  loadBookmarks,
  resetBookmarks,
  type BookmarkGroupItem,
  type BookmarkItem,
} from "../../features/bookmarks";
import { ViewRegistry } from "../app/ViewRegistry";
import { getAppRuntime } from "../actions/appRuntimeRef";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot-safe runtime entry (ADR-0150)
import { createSearchController, type SearchController } from "../../features/search/runtime";
import {
  getTestWorkspace,
  openTabForTest,
  resetEmptyTestWorkspace,
} from "./testUtils";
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

// Bookmark mutations pull through the persistence seam on every write, so
// the fake backend lives there: saves capture the item tree (ids intact)
// and loads hand back the last saved tree.
const backend = vi.hoisted(() => ({
  items: [] as unknown[],
  saves: [] as unknown[][],
}));

vi.mock("../../features/bookmarks/lib/persistence", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("../../features/bookmarks/lib/persistence")
    >();
  return {
    ...original,
    loadBookmarksFromBackend: async () =>
      JSON.parse(JSON.stringify(backend.items)),
    saveBookmarksToBackend: async (items: unknown[]) => {
      backend.items = JSON.parse(JSON.stringify(items));
      backend.saves.push(JSON.parse(JSON.stringify(items)));
    },
  };
});

function group(id: string, title: string): BookmarkGroupItem {
  return { id, type: "group", title, ctime: 1, items: [] };
}

// Pull-on-read bookmarks: the service loads from the backend on every
// mutation, so tests seed the backend and load through the store instead
// of writing store items directly.
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function seedBookmarks(items: BookmarkItem[]): Promise<void> {
  backend.items = cloneJson(items);
  await loadBookmarks();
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
  let search: SearchController;
  beforeEach(async () => {
    search = createSearchController();
    vi.clearAllMocks();
    backend.items = [];
    backend.saves = [];
    vi.mocked(hostCall).mockImplementation(async (command) => {
      if (command === "classify_entry") {
        return { document: null, content: "text" } as never;
      }
      return undefined as never;
    });
    resetEmptyTestWorkspace();
    // Bookmark persistence resolves its transport from the installed view
    // services; the backend itself is mocked below, so a stub transport is
    // enough to keep the service's load/mutate path alive.
    installViewServices({
      directTransport: {} as never,
      vaultPath: null,
    } as unknown as ViewServices);
    // `openNote` routes through `app.views`; give the test runtime a
    // registry with a markdown view so bookmark opens land in a tab.
    const views = new ViewRegistry();
    views.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
    });
    const runtimeApp = getAppRuntime()!.app as {
      views?: unknown;
      endpoints?: unknown;
      search?: SearchController;
    };
    runtimeApp.views = views;
    runtimeApp.search = search;
    // Path classification resolves through the app's endpoint tables when a
    // runtime is registered; bind them to the mocked host so opening a
    // bookmark routes to the registered view instead of the OS.
    runtimeApp.endpoints = { queries: mockQueries() };
    resetBookmarks();
    await seedBookmarks([]);
    search.setState({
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

    openTabForTest({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });

    expect(commandService.isAvailable("bookmarks:bookmark-active")).toBe(true);
    expect(commandService.isAvailable("bookmarks:bookmark-folder")).toBe(true);
    expect(commandService.isAvailable("bookmarks:remove-active")).toBe(false);
  });

  it("bookmarks the active note into the chosen group with a custom title", async () => {
    openTabForTest({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    await seedBookmarks([group("g1", "Work")]);

    await pickGroup("bookmarks:bookmark-active", "Work");

    await vi.waitFor(() => {
      const work = getBookmarksSnapshot()[0];
      expect(work?.type).toBe("group");
      if (work?.type === "group") {
        expect(work.items).toHaveLength(1);
        expect(work.items[0]).toMatchObject({
          type: "file",
          path: "Projects/Roadmap.md",
          title: "My custom title",
        });
      }
    });
    expect(backend.saves.at(-1)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "group", title: "Work" }),
      ]),
    );
  });

  it("creates a target group in place and files the active note into it with a custom title", async () => {
    openTabForTest({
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

    await vi.waitFor(() => {
      const work = getBookmarksSnapshot().find(
        (item) => item.type === "group" && item.title === "Work",
      );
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
  });

  it("bookmarks the active note's folder and active search at the root with default titles", async () => {
    openTabForTest({
      path: "Projects/Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    await pickGroup("bookmarks:bookmark-folder", "Bookmarks root", "");
    await vi.waitFor(() => {
      expect(getBookmarksSnapshot()[0]).toMatchObject({
        type: "folder",
        path: "Projects",
      });
    });
    expect(getBookmarksSnapshot()[0]?.title).toBeUndefined();

    resetEmptyTestWorkspace();
    (getAppRuntime()!.app as unknown as { search?: SearchController }).search = search;
    search.setState({ searchQuery: "tag:#todo" });
    await pickGroup("bookmarks:bookmark-search", "Bookmarks root", "");
    await vi.waitFor(() => {
      expect(getBookmarksSnapshot()[1]).toMatchObject({
        type: "search",
        query: "tag:#todo",
      });
    });
  });

  it("opens a bookmarked note, search and folder through the palette picker", async () => {
    await seedBookmarks([
      { id: "f1", type: "file", path: "Roadmap.md", ctime: 1 },
      { id: "s1", type: "search", query: "tag:#todo", ctime: 2 },
      { id: "d1", type: "folder", path: "Projects", ctime: 3 },
    ]);

    const step = commandService.getPaletteStep("bookmarks:open");
    expect(step).toBeDefined();
    const options = await step!.loadItems();

    await options.find((option) => option.id === "f1")!.onSelect("");
    await vi.waitFor(() => {
      const active = getTestWorkspace()
        .getAllLeaves()
        .find((leaf) => leaf.state.path === "Roadmap.md");
      expect(active).toBeDefined();
    });

    await options.find((option) => option.id === "s1")!.onSelect("");
    expect(search.getState().searchQuery).toBe("tag:#todo");
    expect(search.getState().isSearchOpen).toBe(true);

    await options.find((option) => option.id === "d1")!.onSelect("");
    expect(getTestWorkspace().leftSplit.collapsed).toBe(false);
  });

  it("removes only the bookmark for the active note", async () => {
    const tabId = openTabForTest({
      path: "Roadmap.md",
      title: "Roadmap",
      viewType: "markdown",
    });
    expect(commandService.execute("bookmarks:remove-active")).toBe(false);

    await addBookmark({ type: "file", path: "Roadmap.md" });
    await addBookmark({ type: "file", path: "Other.md" });

    expect(commandService.execute("bookmarks:remove-active")).toBe(true);
    await vi.waitFor(() => {
      const paths = getBookmarksSnapshot().map((item) =>
        "path" in item ? item.path : "",
      );
      expect(paths).toEqual(["Other.md"]);
    });
    expect(isPathBookmarked("Roadmap.md")).toBe(false);
    expect(tabId).toBeTruthy();
  });
});
