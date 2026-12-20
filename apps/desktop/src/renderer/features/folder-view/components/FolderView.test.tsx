import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import type { FolderViewEntry, FolderViewResult, FolderViewState } from "../types";
import { FolderView } from "./FolderView";

const {
  runMock,
  patchMock,
  resetMock,
  movePathsMock,
  renameNoteMock,
  trashPathsMock,
  duplicateFileMock,
} = vi.hoisted(() => ({
  runMock: vi.fn(),
  patchMock: vi.fn(),
  resetMock: vi.fn(),
  movePathsMock: vi.fn(),
  renameNoteMock: vi.fn(),
  trashPathsMock: vi.fn(),
  duplicateFileMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    // Folder actions ride the platform singleton `sendDirectCommand`:
    // route each command to the same mocks the query table used to serve.
    sendDirectCommand: async (command: string, args?: Record<string, unknown>) => {
      switch (command) {
        case "rename_note":
        case "rename_path":
          return renameNoteMock(args);
        case "duplicate_file":
          return duplicateFileMock(args);
        case "host_trash_paths":
          return trashPathsMock((args?.paths as string[]) ?? []);
        default:
          throw new Error(`unexpected direct command in test: ${command}`);
      }
    },
    trashPaths: (paths: string[]) =>
      trashPathsMock(paths).then(() => ({ success: true })),
    createEndpointTables: (transport: never) => ({
      ...original.createEndpointTables(transport),
      hostCommands: {
        ...original.createEndpointTables(transport).hostCommands,
        host_trash_paths: (args: { paths: string[] }) =>
          trashPathsMock(args.paths).then(() => ({
            ok: true,
            value: { success: true },
          })),
      },
      queries: {
        ...original.createEndpointTables(transport).queries,
      run_folder_view_window: (args: unknown) =>
        runMock(args).then((value: unknown) => ({ ok: true, value })),
      patch_folder_view: (args: unknown) =>
        patchMock(args).then((value: unknown) => ({ ok: true, value })),
      reset_folder_view: (args: unknown) =>
        resetMock(args).then((value: unknown) => ({ ok: true, value })),
      move_paths: (args: unknown) =>
        movePathsMock(args).then(() => ({ ok: true, value: { success: true } })),
      rename_note: (args: unknown) =>
        renameNoteMock(args).then(() => ({ ok: true, value: {} })),
      rename_path: (args: unknown) =>
        renameNoteMock(args).then(() => ({ ok: true, value: {} })),
      duplicate_file: (args: unknown) =>
        duplicateFileMock(args).then((value: unknown) => ({ ok: true, value })),
      },
    }),
  };
});

function defaultState(): FolderViewState {
  return {
    version: 1,
    layout: "cards",
    sort: { field: "name", direction: "asc" },
    folders_first: true,
    manual_order: [],
  };
}

const ALL_ENTRIES: FolderViewEntry[] = [
  {
    path: "projects/sub",
    name: "sub",
    is_folder: true,
    kind: "folder",
    extension: null,
    modified_ms: 1_700_000_000_000,
    created_ms: null,
    size_bytes: null,
    child_count: 2,
    preview_children: ["projects/sub/z.md"],
  },
  {
    path: "projects/alpha.md",
    name: "alpha",
    is_folder: false,
    kind: "note",
    extension: "md",
    modified_ms: 1_700_000_100_000,
    created_ms: null,
    size_bytes: 42,
  },
  {
    path: "projects/beta.md",
    name: "beta",
    is_folder: false,
    kind: "note",
    extension: "md",
    modified_ms: 1_700_000_200_000,
    created_ms: null,
    size_bytes: 42,
  },
  {
    path: "projects/report.pdf",
    name: "report.pdf",
    is_folder: false,
    kind: "asset",
    extension: "pdf",
    modified_ms: 1_700_000_300_000,
    created_ms: null,
    size_bytes: 2048,
  },
];

let state: FolderViewState;

function resultFor(args: { search?: string | null; offset?: number; count?: number }): FolderViewResult {
  const search = (args.search ?? "").trim().toLowerCase();
  const filtered = search
    ? ALL_ENTRIES.filter((e) => e.name.toLowerCase().includes(search) || e.path.toLowerCase().includes(search))
    : ALL_ENTRIES;
  const offset = args.offset ?? 0;
  const count = args.count ?? 120;
  return {
    folder_path: "projects",
    display_name: "projects",
    state: { ...state, sort: { ...state.sort }, manual_order: [...state.manual_order] },
    items: filtered.slice(offset, offset + count),
    total_count: filtered.length,
    offset,
    has_more: offset + count < filtered.length,
  };
}

function renderView(leaf?: Parameters<typeof FolderView>[0]["leaf"]) {
  return render(
    <FolderView
      leafId="leaf-1"
      tab={{ id: "tab-1", path: "folder://projects", title: "projects", viewType: "folder" }}
      leaf={leaf}
    />,
  );
}

describe("FolderView (folder:// leaf)", () => {
  const openNote = vi.fn();
  const refreshVaultTree = vi.fn(async () => undefined);
  const showNotice = vi.fn();
  const revealFolder = vi.fn();

  const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");

  beforeEach(() => {
    state = defaultState();
    runMock.mockReset();
    runMock.mockImplementation(async (args: { search?: string; offset?: number; count?: number }) =>
      resultFor(args),
    );
    patchMock.mockReset();
    patchMock.mockImplementation(
      async (args: {
        layout?: FolderViewState["layout"];
        sort?: FolderViewState["sort"];
        folders_first?: boolean;
        manual_order?: string[];
        search?: string;
        offset?: number;
        count?: number;
      }) => {
        if (args.layout) state = { ...state, layout: args.layout };
        if (args.sort) state = { ...state, sort: args.sort };
        if (args.folders_first !== undefined) state = { ...state, folders_first: args.folders_first };
        if (args.manual_order) state = { ...state, manual_order: args.manual_order };
        return resultFor(args);
      },
    );
    resetMock.mockReset();
    resetMock.mockImplementation(async () => {
      state = defaultState();
      return resultFor({});
    });
    movePathsMock.mockReset();
    movePathsMock.mockResolvedValue(undefined);
    renameNoteMock.mockReset();
    renameNoteMock.mockResolvedValue({});
    trashPathsMock.mockReset();
    trashPathsMock.mockResolvedValue({ success: true });
    duplicateFileMock.mockReset();
    duplicateFileMock.mockResolvedValue({ path: "projects/report copy.pdf" });
    openNote.mockReset();
    refreshVaultTree.mockReset();
    showNotice.mockReset();
    revealFolder.mockReset();
    installViewServices({
      endpoints: createEndpointTables({} as never),
      openNote,
      refreshVaultTree,
      showNotice,
      revealFolder,
      listFolders: () => ["projects", "projects/sub"],
    } as unknown as ViewServices);
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });
  });

  afterEach(() => {
    if (origOffsetHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
    if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
    cleanup();
  });

  it("renders a single-row toolbar with no base-view chrome", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());
    expect(screen.getByText("sub")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Folder breadcrumbs" })).toBeInTheDocument();
    expect(screen.getByText("Vault")).toBeInTheDocument();
    for (const forbidden of [
      "Default view",
      "Filter",
      "Group",
      "Properties",
      "Table",
      "Kanban",
      "Export CSV",
      "Export as .base",
    ]) {
      expect(screen.queryByText(forbidden)).toBeNull();
    }
    expect(runMock).toHaveBeenCalledWith(expect.objectContaining({ path: "projects", offset: 0 }));
  });

  it("navigates in-place from a folder card and from the Vault breadcrumb", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("sub")).toBeInTheDocument());

    fireEvent.click(screen.getByText("sub"));
    expect(openNote).toHaveBeenLastCalledWith("folder://projects/sub", {
      mode: "current",
      sourceTabId: "tab-1",
    });

    fireEvent.click(screen.getByRole("button", { name: /Vault/ }));
    expect(openNote).toHaveBeenLastCalledWith("folder://", {
      mode: "current",
      sourceTabId: "tab-1",
    });
  });

  it("resets folder-local search state when navigation changes the folder path", async () => {
    const view = renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Search this folder" }));
    expect(screen.getByLabelText("Search in folder")).toBeInTheDocument();

    view.rerender(
      <FolderView
        leafId="leaf-1"
        tab={{
          id: "tab-1",
          path: "folder://projects/sub",
          title: "sub",
          viewType: "folder",
        }}
      />,
    );
    expect(screen.queryByLabelText("Search in folder")).toBeNull();
  });

  it("binds the shared Back/Forward controls to its hosting leaf", async () => {
    const goBack = vi.fn(() => true);
    const goForward = vi.fn(() => true);
    const goToHistory = vi.fn(() => true);
    const leaf = {
      canGoBack: () => true,
      canGoForward: () => false,
      goBack,
      goForward,
      goToHistory,
      getHistorySnapshot: () => ({
        entries: [
          { viewType: "folder", path: "folder://projects", title: "projects" },
          { viewType: "folder", path: "folder://projects/sub", title: "sub" },
        ],
        index: 1,
      }),
      getTitle: () => "sub",
    };
    renderView(leaf);
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    const back = screen.getByRole("button", { name: "Back" });
    const forward = screen.getByRole("button", { name: "Forward" });
    expect(back).not.toBeDisabled();
    expect(forward).toBeDisabled();
    fireEvent.click(back);
    expect(goBack).toHaveBeenCalledTimes(1);
    fireEvent.click(forward);
    expect(goForward).not.toHaveBeenCalled();
  });

  it("switches Cards <-> List optimistically while patch_folder_view is pending", async () => {
    let resolvePatch!: (value: FolderViewResult) => void;
    patchMock.mockImplementationOnce(
      () =>
        new Promise<FolderViewResult>((resolve) => {
          resolvePatch = resolve;
        }),
    );

    const { container } = renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    fireEvent.click(screen.getByText("List"));
    expect(container.querySelector('[data-row-path="projects/alpha.md"]')).not.toBeNull();
    expect(patchMock).toHaveBeenCalledWith(expect.objectContaining({ path: "projects", layout: "list", count: 0 }));

    resolvePatch({
      folder_path: "projects",
      display_name: "projects",
      state: { ...defaultState(), layout: "list" },
      items: [],
      total_count: 0,
      offset: 0,
      has_more: false,
    });

    fireEvent.click(screen.getByText("Cards"));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(expect.objectContaining({ path: "projects", layout: "cards", count: 0 }));
    });
  });

  it("patches sort field, direction, and Folders first via the Sort menu", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText("Modified"));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(
        expect.objectContaining({ path: "projects", sort: { field: "modified", direction: "asc" } }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText("Ascending"));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(
        expect.objectContaining({ sort: { field: "modified", direction: "desc" } }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText("Folders first"));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith(expect.objectContaining({ folders_first: false }));
    });
  });

  it("keeps search collapsed by default and filters via run_folder_view_window search when opened", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    expect(screen.queryByLabelText("Search in folder")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Search this folder" }));
    const searchInput = screen.getByLabelText("Search in folder");
    expect(searchInput).toBeInTheDocument();

    fireEvent.change(searchInput, {
      target: { value: "alp" },
    });
    await waitFor(
      () => {
        expect(runMock).toHaveBeenCalledWith(expect.objectContaining({ search: "alp" }));
      },
      { timeout: 3000 },
    );
    await waitFor(() => expect(screen.queryByText("beta")).toBeNull());
    expect(screen.getByText("alpha")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.keyDown(searchInput, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Search in folder")).toBeNull());
  });

  it("resets the view via reset_folder_view", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByText("Reset view"));
    await waitFor(() => {
      expect(resetMock).toHaveBeenCalledWith(expect.objectContaining({ path: "projects" }));
    });
  });

  it("supports multi-select, F2 rename, duplicate, and non-empty-folder delete confirmation", async () => {
    const { container } = renderView();
    await waitFor(() => expect(screen.getByText("alpha")).toBeInTheDocument());

    const alphaSurface = container.querySelector(
      '[data-note-card="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    expect(alphaSurface).not.toBeNull();
    fireEvent.click(alphaSurface, { ctrlKey: true });
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(openNote).not.toHaveBeenCalled();

    // F2 rename dialog
    fireEvent.keyDown(alphaSurface, { key: "F2" });
    const input = await screen.findByRole("textbox", { name: "New name" });
    expect(input).toHaveValue("alpha");
    fireEvent.change(input, { target: { value: "alpha-v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => {
      expect(renameNoteMock).toHaveBeenCalledWith({ path: "projects/alpha.md", new_name: "alpha-v2" });
    });

    // Duplicate an asset from its entry menu
    fireEvent.click(screen.getByRole("button", { name: "Actions for report.pdf" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => {
      expect(duplicateFileMock).toHaveBeenCalledWith({ path: "projects/report.pdf" });
    });

    // Non-empty folder delete asks for confirmation
    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText(/Delete “sub”\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(trashPathsMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(trashPathsMock).toHaveBeenCalledWith(["projects/sub"]);
    });
  });

  // --- Virtual-index behaviour at 25k (pages fetched on demand) ---

  const BIG_TOTAL = 25000;

  function bigResult(args: { offset?: number; count?: number }): FolderViewResult {
    const offset = args.offset ?? 0;
    const count = args.count ?? 120;
    const items: FolderViewEntry[] = [];
    for (let i = offset; i < Math.min(BIG_TOTAL, offset + count); i++) {
      items.push({
        path: `projects/entry-${i}.md`,
        name: `entry-${i}`,
        is_folder: false,
        kind: "note",
        extension: "md",
        modified_ms: 1_700_000_000_000 + i,
        created_ms: null,
        size_bytes: null,
      });
    }
    return {
      folder_path: "projects",
      display_name: "projects",
      state: { ...state, sort: { ...state.sort }, manual_order: [...state.manual_order] },
      items,
      total_count: BIG_TOTAL,
      offset,
      has_more: offset + count < BIG_TOTAL,
    };
  }

  function useBigFolder() {
    runMock.mockImplementation(async (args: { offset?: number; count?: number }) =>
      bigResult(args),
    );
  }

  function firstCardSurface(container: HTMLElement): HTMLElement {
    const surface = container.querySelector(
      '[data-note-card="projects/entry-0.md"] [data-card-surface]',
    ) as HTMLElement | null;
    if (!surface) throw new Error("entry-0 card surface not rendered");
    return surface;
  }

  it("End key fetches the last page instead of stopping at the loaded subset", async () => {
    useBigFolder();
    const { container } = renderView();
    await waitFor(() => expect(screen.getByText("entry-0")).toBeInTheDocument());

    fireEvent.keyDown(firstCardSurface(container), { key: "End" });

    await waitFor(() => {
      expect(runMock).toHaveBeenCalledWith(expect.objectContaining({ offset: 24960 }));
    });
  });

  it("Shift+End extends selection across every unloaded page", async () => {
    useBigFolder();
    const { container } = renderView();
    await waitFor(() => expect(screen.getByText("entry-0")).toBeInTheDocument());

    fireEvent.keyDown(firstCardSurface(container), { key: "End", shiftKey: true });

    await waitFor(() => expect(screen.getByText("25000 selected")).toBeInTheDocument(), {
      timeout: 5000,
    });
  });

  it("Ctrl+A selects the full virtual folder, not just the loaded page", async () => {
    useBigFolder();
    const { container } = renderView();
    await waitFor(() => expect(screen.getByText("entry-0")).toBeInTheDocument());

    fireEvent.keyDown(firstCardSurface(container), { key: "a", ctrlKey: true });

    await waitFor(() => expect(screen.getByText("25000 selected")).toBeInTheDocument(), {
      timeout: 5000,
    });
  });

  it("switching to Manual order with a partial window persists the full 25k order", async () => {
    useBigFolder();
    patchMock.mockImplementation(
      async (args: { offset?: number; count?: number }) => bigResult(args),
    );
    renderView();
    await waitFor(() => expect(screen.getByText("entry-0")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText("Manual"));

    await waitFor(() => expect(patchMock).toHaveBeenCalled());
    const arg = patchMock.mock.calls[0]![0] as { manual_order?: string[]; sort?: unknown };
    expect(arg.sort).toEqual({ field: "manual", direction: "asc" });
    expect(arg.manual_order).toHaveLength(BIG_TOTAL);
    expect(arg.manual_order![0]).toBe("projects/entry-0.md");
    expect(arg.manual_order![BIG_TOTAL - 1]).toBe(`projects/entry-${BIG_TOTAL - 1}.md`);
  });
});
