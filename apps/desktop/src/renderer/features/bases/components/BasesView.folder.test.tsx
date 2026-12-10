import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult } from "../types";
import { BasesView } from "./BasesView";

const {
  runBaseMock,
  movePathsMock,
  patchFolderBaseMock,
  resetFolderBaseMock,
  saveFolderAsBaseMock,
  renameNoteMock,
  renamePathMock,
  trashPathsMock,
  duplicateFileMock,
} = vi.hoisted(() => ({
  runBaseMock: vi.fn(),
  movePathsMock: vi.fn(),
  patchFolderBaseMock: vi.fn(),
  resetFolderBaseMock: vi.fn(),
  saveFolderAsBaseMock: vi.fn(),
  renameNoteMock: vi.fn(),
  renamePathMock: vi.fn(),
  trashPathsMock: vi.fn(),
  duplicateFileMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    trashPaths: (paths: string[]) =>
      trashPathsMock(paths).then(() => ({ success: true })),
    queries: {
      ...original.queries,
      run_base: (args: unknown) =>
        runBaseMock(args).then((value: unknown) => ({ ok: true, value })),
      run_base_window: (args: unknown) =>
        runBaseMock(args).then((value: unknown) => ({ ok: true, value })),
      move_paths: (args: unknown) =>
        movePathsMock(args).then(() => ({ ok: true, value: { success: true } })),
      patch_folder_base: (args: unknown) =>
        patchFolderBaseMock(args).then((value: unknown) => ({ ok: true, value })),
      reset_folder_base: (args: unknown) =>
        resetFolderBaseMock(args).then(() => ({ ok: true, value: { success: true } })),
      save_folder_as_base: (args: unknown) =>
        saveFolderAsBaseMock(args).then((value: unknown) => ({ ok: true, value })),
      rename_note: (args: unknown) =>
        renameNoteMock(args).then(() => ({ ok: true, value: {} })),
      rename_path: (args: unknown) =>
        renamePathMock(args).then(() => ({ ok: true, value: {} })),
      duplicate_file: (args: unknown) =>
        duplicateFileMock(args).then((value: unknown) => ({ ok: true, value })),
    },
  };
});

function folderBaseResult(overrides: Partial<BaseResult> = {}): BaseResult {
  return {
    view: "Default view",
    view_state: {
      sort: [],
      group_by: null,
      order: ["file.name"],
      limit: 0,
      filters: null,
    },
    view_type: "cards",
    view_data: {},
    source: "files",
    views: ["Default view"],
    columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
    properties: [
      { id: "file.name", label: "File name", kind: "text", group: "file", icon: "file-text", editable: false, identity: true, origin: "builtin" },
    ],
    identity_property: "file.name",
    base_backlinks: 0,
    rows: [
      {
        path: "projects/sub",
        cells: { "file.name": { type: "text", value: "sub" } },
        group: null,
        is_folder: true,
      },
      {
        path: "projects/alpha.md",
        cells: { "file.name": { type: "text", value: "alpha" } },
        group: null,
      },
    ],
    summaries: {},
    groups: [],
    errors: [],
    total: 2,
    available: 2,
    shown: 2,
    page: 0,
    page_size: 200,
    has_more: false,
    truncated: false,
    ...overrides,
  };
}

describe("BasesView folder:// integration", () => {
  const openNote = vi.fn();
  const refreshVaultTree = vi.fn(async () => undefined);
  const showNotice = vi.fn();

  const origOffsetHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  );
  const origOffsetWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetWidth",
  );

  beforeEach(() => {
    runBaseMock.mockReset();
    movePathsMock.mockReset();
    movePathsMock.mockResolvedValue(undefined);
    patchFolderBaseMock.mockReset();
    patchFolderBaseMock.mockResolvedValue({});
    resetFolderBaseMock.mockReset();
    resetFolderBaseMock.mockResolvedValue({ success: true });
    saveFolderAsBaseMock.mockReset();
    saveFolderAsBaseMock.mockResolvedValue({
      path: "projects/projects.base",
      saved: true,
    });
    renameNoteMock.mockReset();
    renameNoteMock.mockResolvedValue({});
    renamePathMock.mockReset();
    renamePathMock.mockResolvedValue({});
    trashPathsMock.mockReset();
    trashPathsMock.mockResolvedValue({ success: true });
    duplicateFileMock.mockReset();
    duplicateFileMock.mockResolvedValue({
      path: "projects/alpha copy.md",
      name: "alpha copy.md",
    });
    openNote.mockReset();
    refreshVaultTree.mockReset();
    showNotice.mockReset();
    installViewServices({
      openNote,
      refreshVaultTree,
      showNotice,
    } as unknown as ViewServices);
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (origOffsetHeight) {
      Object.defineProperty(
        HTMLElement.prototype,
        "offsetHeight",
        origOffsetHeight,
      );
    }
    if (origOffsetWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        "offsetWidth",
        origOffsetWidth,
      );
    }
    cleanup();
  });

  it("evaluates folder:// tab via run_base and supports folder navigation and modifier selection", async () => {
    runBaseMock.mockResolvedValue(folderBaseResult());

    render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("sub")).toBeInTheDocument();
    });
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(runBaseMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: "folder://projects" }),
    );

    // Plain click on subfolder navigates in-place in the same tab.
    fireEvent.click(screen.getByText("sub"));
    expect(openNote).toHaveBeenLastCalledWith("folder://projects/sub", {
      mode: "current",
      sourceTabId: "tab-folder-1",
    });

    // Cmd/Ctrl + click toggles selection instead of navigating.
    fireEvent.click(screen.getByText("sub"), { ctrlKey: true });
    expect(openNote).toHaveBeenCalledTimes(1);
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    // Note click opens the note.
    fireEvent.click(screen.getByText("alpha"));
    expect(openNote).toHaveBeenLastCalledWith("projects/alpha.md", {
      mode: "current",
    });
  });

  it("re-queries when tab.path changes in-place (subfolder navigation or back/forward)", async () => {
    runBaseMock
      .mockResolvedValueOnce(
        folderBaseResult({ view: "Board", view_type: "cards" }),
      )
      .mockResolvedValueOnce(
        folderBaseResult({
          view: "Default view",
          rows: [
            {
              path: "projects/sub/child.md",
              cells: { "file.name": { type: "text", value: "child" } },
              group: null,
            },
          ],
          total: 1,
          available: 1,
          shown: 1,
        }),
      );

    const { rerender } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
          docEpoch: 0,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    rerender(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects/sub",
          title: "sub",
          viewType: "base",
          docEpoch: 1,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("child")).toBeInTheDocument();
    });
    expect(runBaseMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: "folder://projects/sub",
        view: null,
        offset: 0,
      }),
    );
  });

  it("switches folder base from Grid to List via toolbar and sorts via List column headers", async () => {
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        rows: [
          {
            path: "projects/sub",
            cells: {
              "file.name": { type: "text", value: "sub" },
              "file.mtime": { type: "datetime", value: "2026-12-01T10:00:00" },
            },
            group: null,
            is_folder: true,
          },
          {
            path: "projects/alpha.md",
            cells: {
              "file.name": { type: "text", value: "alpha" },
              "file.mtime": { type: "datetime", value: "2026-12-02T10:00:00" },
            },
            group: null,
          },
          {
            path: "projects/beta.md",
            cells: {
              "file.name": { type: "text", value: "beta" },
              "file.mtime": { type: "datetime", value: "2026-12-03T10:00:00" },
            },
            group: null,
          },
        ],
        total: 3,
        available: 3,
        shown: 3,
      }),
    );

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("navigation", { name: "Folder breadcrumbs" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    fireEvent.click(await screen.findByText("Configure view"));
    fireEvent.click(screen.getByRole("button", { name: "Layout selector" }));
    fireEvent.click(await screen.findByText("List"));

    const titleHeader = await screen.findByRole("button", { name: /Sort by Title/i });
    expect(screen.getByRole("button", { name: /Sort by Date modified/i })).toBeInTheDocument();

    fireEvent.click(titleHeader);
    expect(titleHeader).toHaveAttribute("data-sort-direction", "asc");
    fireEvent.click(titleHeader);
    expect(titleHeader).toHaveAttribute("data-sort-direction", "desc");

    const rows = Array.from(container.querySelectorAll("[data-row-path]")).map((el) =>
      el.getAttribute("data-row-path"),
    );
    expect(rows).toEqual([
      "projects/sub",
      "projects/beta.md",
      "projects/alpha.md",
    ]);
  });

  it("supports modifier and range selection with a batch action bar", async () => {
    runBaseMock.mockResolvedValue(folderBaseResult({
      rows: [
        { path: "projects/alpha.md", cells: { "file.name": { type: "text", value: "alpha" } }, group: null },
        { path: "projects/beta.md", cells: { "file.name": { type: "text", value: "beta" } }, group: null },
        { path: "projects/gamma.md", cells: { "file.name": { type: "text", value: "gamma" } }, group: null },
        { path: "projects/sub", cells: { "file.name": { type: "text", value: "sub" } }, group: null, is_folder: true },
      ],
      total: 4,
      available: 4,
      shown: 4,
    }));
    const { container } = render(
      <BasesView paneId="pane-1" tab={{
        id: "tab-folder-1",
        path: "folder://projects",
        title: "projects",
        viewType: "base",
      }} />,
    );
    await screen.findByText("alpha");
    const alpha = container.querySelector('[data-note-card="projects/alpha.md"] [data-card-surface]');
    const gamma = container.querySelector('[data-note-card="projects/gamma.md"] [data-card-surface]');
    expect(gamma).not.toBeNull();
    expect(alpha).not.toBeNull();
    fireEvent.click(alpha!, { ctrlKey: true });
    fireEvent.click(gamma!, { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to…" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move to…" }));
    fireEvent.click(await screen.findByRole("option", { name: "projects/sub" }));
    await waitFor(() => expect(movePathsMock).toHaveBeenCalledWith({
      source_paths: ["projects/alpha.md", "projects/beta.md", "projects/gamma.md"],
      destination_rel_path: "projects/sub",
    }));
    fireEvent.keyDown(gamma!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("3 selected")).not.toBeInTheDocument());
  });

  it("switches card drag to Manual sort and moves notes into FolderCard via move_paths", async () => {
    const result = folderBaseResult({
      rows: [
        {
          path: "projects/sub",
          cells: { "file.name": { type: "text", value: "sub" } },
          group: null,
          is_folder: true,
        },
        {
          path: "projects/alpha.md",
          cells: { "file.name": { type: "text", value: "alpha" } },
          group: null,
        },
        {
          path: "projects/beta.md",
          cells: { "file.name": { type: "text", value: "beta" } },
          group: null,
        },
      ],
      total: 3,
      available: 3,
      shown: 3,
    });
    runBaseMock.mockResolvedValue(result);

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(
        container.querySelector('[data-grid-card-key="projects/alpha.md"]'),
      ).not.toBeNull();
    });

    const mockRect = (el: HTMLElement, left: number) => {
      el.getBoundingClientRect = () =>
        ({
          x: left,
          y: 16,
          left,
          top: 16,
          width: 220,
          height: 264,
          right: left + 220,
          bottom: 280,
          toJSON: () => ({}),
        }) as DOMRect;
    };

    const folderCard = container.querySelector(
      '[data-grid-card-key="projects/sub"]',
    ) as HTMLElement;
    const alphaCard = container.querySelector(
      '[data-grid-card-key="projects/alpha.md"]',
    ) as HTMLElement;
    const betaCard = container.querySelector(
      '[data-grid-card-key="projects/beta.md"]',
    ) as HTMLElement;
    mockRect(folderCard, 16);
    mockRect(alphaCard, 260);
    mockRect(betaCard, 504);

    // A gap/card reorder from the current title sort switches the folder to Manual.
    fireEvent.pointerDown(alphaCard, { button: 0, clientX: 300, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 540, clientY: 60 });
    fireEvent.pointerUp(window, { clientX: 540, clientY: 60 });
    await waitFor(() => {
      expect(patchFolderBaseMock).toHaveBeenCalledWith({
        path: "projects",
        sort: [{ property: "manual", direction: "asc" }],
        manual_order: ["projects/sub", "projects/beta.md", "projects/alpha.md"],
      });
    });
    // Dragging alpha over FolderCard moves the note into the subfolder and refreshes.
    const movedAlpha = container.querySelector(
      '[data-grid-card-key="projects/alpha.md"]',
    ) as HTMLElement;
    const movedFolder = container.querySelector(
      '[data-grid-card-key="projects/sub"]',
    ) as HTMLElement;
    mockRect(movedFolder, 16);
    mockRect(movedAlpha, 504);

    fireEvent.pointerDown(movedAlpha, { button: 0, clientX: 540, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 100 });

    await waitFor(() => {
      expect(movePathsMock).toHaveBeenCalledWith({
        source_paths: ["projects/alpha.md"],
        destination_rel_path: "projects/sub",
      });
      expect(refreshVaultTree).toHaveBeenCalledTimes(1);
      expect(runBaseMock).toHaveBeenCalledTimes(2);
    });
  });

  it("supports List drag reorder and move-to-folder, switching a sorted list to Manual", async () => {
    const result = folderBaseResult({
      view_type: "list",
      view_state: {
        sort: [{ property: "file.name", direction: "asc" }],
        group_by: null,
        order: ["file.name"],
        limit: 0,
        filters: null,
      },
      rows: [
        {
          path: "projects/sub",
          cells: { "file.name": { type: "text", value: "sub" } },
          group: null,
          is_folder: true,
        },
        {
          path: "projects/alpha.md",
          cells: { "file.name": { type: "text", value: "alpha" } },
          group: null,
        },
        {
          path: "projects/beta.md",
          cells: { "file.name": { type: "text", value: "beta" } },
          group: null,
        },
      ],
      total: 3,
      available: 3,
      shown: 3,
    });
    runBaseMock.mockResolvedValue(result);

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-list-dnd",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-row-path="projects/alpha.md"]')).not.toBeNull();
    });

    const row = (path: string, top: number) => {
      const root = container.querySelector(`[data-row-path="${path}"]`) as HTMLElement;
      const slot = root.querySelector("[data-grid-card-key]") as HTMLElement;
      const rect = {
        x: 0,
        y: top,
        left: 0,
        top,
        width: 800,
        height: 32,
        right: 800,
        bottom: top + 32,
        toJSON: () => ({}),
      } as DOMRect;
      root.getBoundingClientRect = () => rect;
      slot.getBoundingClientRect = () => rect;
      return root;
    };
    const folder = row("projects/sub", 32);
    const alpha = row("projects/alpha.md", 64);
    row("projects/beta.md", 96);

    fireEvent.pointerDown(alpha, { button: 0, clientX: 100, clientY: 74 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 112 });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 112 });

    await waitFor(() => {
      expect(patchFolderBaseMock).toHaveBeenCalledWith({
        path: "projects",
        sort: [{ property: "manual", direction: "asc" }],
        manual_order: ["projects/sub", "projects/beta.md", "projects/alpha.md"],
      });
    });

    const reorderedBeta = container.querySelector(
      '[data-row-path="projects/beta.md"]',
    ) as HTMLElement;
    fireEvent.pointerDown(reorderedBeta, { button: 0, clientX: 100, clientY: 106 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 48 });
    expect(folder).toHaveAttribute("data-drop-target", "true");
    fireEvent.pointerUp(window, { clientX: 100, clientY: 48 });

    await waitFor(() => {
      expect(movePathsMock).toHaveBeenCalledWith({
        source_paths: ["projects/beta.md"],
        destination_rel_path: "projects/sub",
      });
    });
  });

  it("persists layout, sort, folders_first, and manual_order to WorkspaceDb, and supports Reset and Save as .base", async () => {
    runBaseMock
      .mockResolvedValueOnce(
        folderBaseResult({
          view_type: "cards",
          folders_first: true,
          rows: [
            {
              path: "projects/sub",
              cells: { "file.name": { type: "text", value: "sub" } },
              group: null,
              is_folder: true,
              child_count: 2,
              preview_children: ["projects/sub/z.md", "projects/sub/a.md"],
            },
            {
              path: "projects/alpha.md",
              cells: { "file.name": { type: "text", value: "alpha" } },
              group: null,
            },
            {
              path: "projects/beta.md",
              cells: { "file.name": { type: "text", value: "beta" } },
              group: null,
            },
          ],
          total: 3,
          available: 3,
          shown: 3,
        }),
      )
      .mockResolvedValue(folderBaseResult());

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    // Switch layout -> persists view_type: "list"
    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    fireEvent.click(await screen.findByText("Configure view"));
    fireEvent.click(screen.getByRole("button", { name: "Layout selector" }));
    fireEvent.click(await screen.findByText("List"));
    expect(patchFolderBaseMock).toHaveBeenCalledWith({
      path: "projects",
      view_type: "list",
    });

    // Toggle Folders first -> persists folders_first: false
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText(/Folders first/));
    expect(patchFolderBaseMock).toHaveBeenCalledWith({
      path: "projects",
      folders_first: false,
    });

    // Switch back to Cards and Manual -> persists sort and row-key manual_order
    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    fireEvent.click(await screen.findByText("Configure view"));
    fireEvent.click(screen.getByRole("button", { name: "Layout selector" }));
    fireEvent.click(await screen.findByText("Cards"));
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText("Manual"));
    expect(patchFolderBaseMock).toHaveBeenCalledWith({
      path: "projects",
      sort: [{ property: "manual", direction: "asc" }],
      manual_order: ["projects/alpha.md", "projects/beta.md", "projects/sub"],
    });

    // Drag alpha over beta -> persists updated row-key manual_order
    const alphaCard = container.querySelector(
      '[data-grid-card-key="projects/alpha.md"]',
    ) as HTMLElement;
    const betaCard = container.querySelector(
      '[data-grid-card-key="projects/beta.md"]',
    ) as HTMLElement;
    const mockRect = (el: HTMLElement, left: number) => {
      el.getBoundingClientRect = () =>
        ({
          x: left,
          y: 16,
          left,
          top: 16,
          width: 220,
          height: 264,
          right: left + 220,
          bottom: 280,
          toJSON: () => ({}),
        }) as DOMRect;
    };
    mockRect(alphaCard, 16);
    mockRect(betaCard, 260);

    fireEvent.pointerDown(alphaCard, { button: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 60 });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 60 });

    await waitFor(() => {
      expect(patchFolderBaseMock).toHaveBeenCalledWith({
        path: "projects",
        manual_order: ["projects/beta.md", "projects/alpha.md", "projects/sub"],
      });
    });

    // Reset to default -> calls reset_folder_base and refreshes
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByText("Reset to default"));
    await waitFor(() => {
      expect(resetFolderBaseMock).toHaveBeenCalledWith({ path: "projects" });
      expect(runBaseMock).toHaveBeenCalledTimes(2);
    });

    // Save as .base -> calls save_folder_as_base, refreshes vault tree & query, and emits toast notice
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByText("Save as .base"));
    await waitFor(() => {
      expect(saveFolderAsBaseMock).toHaveBeenCalledWith({ path: "projects" });
      expect(refreshVaultTree).toHaveBeenCalledTimes(1);
      expect(runBaseMock).toHaveBeenCalledTimes(3);
      expect(showNotice).toHaveBeenCalledWith("Saved projects/projects.base");
    });
    expect(screen.queryByText("Saved projects/projects.base")).not.toBeInTheDocument();
  });

  it("hydrates persisted WorkspaceDb layout, sort, folders_first, and preview_children from run_base", async () => {
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        view_type: "list",
        view_state: {
          sort: [{ property: "manual", direction: "asc" }],
          group_by: null,
          order: ["file.name"],
          limit: 0,
          filters: null,
        },
        folders_first: false,
        manual_order: ["projects/beta.md", "projects/sub"],
        rows: [
          {
            path: "projects/beta.md",
            cells: { "file.name": { type: "text", value: "beta" } },
            group: null,
          },
          {
            path: "projects/sub",
            cells: { "file.name": { type: "text", value: "sub" } },
            group: null,
            is_folder: true,
            child_count: 2,
            preview_children: ["projects/sub/z.md", "projects/sub/a.md"],
          },
        ],
        total: 2,
        available: 2,
        shown: 2,
      }),
    );

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-2",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      const rows = Array.from(container.querySelectorAll("[data-row-path]")).map((el) =>
        el.getAttribute("data-row-path"),
      );
      expect(rows).toEqual(["projects/beta.md", "projects/sub"]);
    });
    expect(screen.getByRole("navigation", { name: "Folder breadcrumbs" })).toBeInTheDocument();
  });

  it("uses shadcn Dialogs for F2 rename and non-empty folder delete confirmation", async () => {
    const promptSpy = vi.spyOn(window, "prompt").mockImplementation(() => null);
    const confirmSpy = vi.spyOn(window, "confirm").mockImplementation(() => false);
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        rows: [
          {
            path: "projects/sub",
            cells: { "file.name": { type: "text", value: "sub" } },
            group: null,
            is_folder: true,
            child_count: 2,
          },
          {
            path: "projects/alpha.md",
            cells: { "file.name": { type: "text", value: "alpha" } },
            group: null,
          },
        ],
      }),
    );

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-dialogs",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    // Select alpha and press F2 to open Rename dialog.
    const alphaSurface = container.querySelector(
      '[data-note-card="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    fireEvent.click(alphaSurface, { ctrlKey: true });
    fireEvent.keyDown(alphaSurface, { key: "F2" });

    const input = await screen.findByRole("textbox", { name: "New name" });
    expect(input).toHaveValue("alpha");
    fireEvent.change(input, { target: { value: "alpha-v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));

    await waitFor(() => {
      expect(renameNoteMock).toHaveBeenCalledWith({
        path: "projects/alpha.md",
        new_name: "alpha-v2",
      });
    });

    // Non-empty folder single delete opens confirmation dialog.
    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText(/Delete “sub”\?/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(trashPathsMock).not.toHaveBeenCalled();

    // Multi-select delete including a non-empty folder opens confirmation dialog.
    const subSurface = container.querySelector(
      '[data-folder-card="projects/sub"] [data-card-surface]',
    ) as HTMLElement;
    fireEvent.click(subSurface, { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByText(/Delete 2 selected items\?/),
    ).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }),
    );
    await waitFor(() => {
      expect(trashPathsMock).toHaveBeenCalledWith([
        "projects/sub",
        "projects/alpha.md",
      ]);
    });

    expect(promptSpy).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
    confirmSpy.mockRestore();
  });

  it("duplicates any non-folder file and threads noteScope-aware openNote into card menus", async () => {
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        rows: [
          {
            path: "projects/sub",
            cells: { "file.name": { type: "text", value: "sub" } },
            group: null,
            is_folder: true,
          },
          {
            path: "projects/report.pdf",
            cells: { "file.name": { type: "text", value: "report" } },
            group: null,
          },
        ],
      }),
    );

    render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-dup",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("report")).toBeInTheDocument();
    });

    // Non-markdown files expose Duplicate.
    fireEvent.click(screen.getByRole("button", { name: "Actions for report" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => {
      expect(duplicateFileMock).toHaveBeenCalledWith({
        path: "projects/report.pdf",
      });
    });

    // Folders do not expose Duplicate, and menu Open preserves sourceTabId via noteScope.
    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open" }));
    expect(openNote).toHaveBeenCalledWith("folder://projects/sub", {
      mode: "current",
      sourceTabId: "tab-folder-dup",
    });
  });

  it("gates multi-selection and keyboard shortcuts off in real .base files and Table view", async () => {
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        view_type: "cards",
        backing_base_path: undefined,
      }),
    );

    const { container, rerender } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-real-base",
          path: "projects/projects.base",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    // Cmd/Ctrl-click in a real .base cards view opens in new tab rather than selecting.
    const alphaSurface = container.querySelector(
      '[data-note-card="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    fireEvent.click(alphaSurface, { ctrlKey: true });
    expect(openNote).toHaveBeenLastCalledWith("projects/alpha.md", {
      mode: "tab",
    });
    expect(screen.queryByText(/selected/)).toBeNull();

    fireEvent.keyDown(alphaSurface, { key: "a", ctrlKey: true });
    expect(screen.queryByText(/selected/)).toBeNull();

    // Table view in folder:// also gates selection shortcuts off.
    runBaseMock.mockResolvedValue(
      folderBaseResult({
        view_type: "table",
        backing_base_path: "projects/projects.base",
      }),
    );
    rerender(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-table",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
          docEpoch: 1,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("grid", { name: "Base results" })).toBeInTheDocument();
    });
    const grid = screen.getByRole("grid", { name: "Base results" });
    fireEvent.keyDown(grid, { key: "a", ctrlKey: true });
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("keeps folder selection and mutation props off in non-folder:// .base cards and list views", async () => {
    runBaseMock.mockResolvedValue(folderBaseResult({ view_type: "cards" }));

    const { container, rerender } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-real-base-cards",
          path: "projects/projects.base",
          title: "projects",
          viewType: "base",
          docEpoch: 0,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    // Cards view: no folder-entry mutations in menu, no selection on F2/Ctrl+click.
    fireEvent.click(screen.getByRole("button", { name: "Actions for alpha" }));
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Move to…" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(openNote).toHaveBeenLastCalledWith("projects/alpha.md", { mode: "current" });

    const alphaCard = container.querySelector('[data-note-card="projects/alpha.md"]') as HTMLElement;
    fireEvent.keyDown(alphaCard, { key: "F2" });
    expect(screen.queryByRole("textbox", { name: "New name" })).toBeNull();

    // List view: also free of folder selection/mutation props (including Delete).
    runBaseMock.mockResolvedValue(folderBaseResult({ view_type: "list" }));
    rerender(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-real-base-list",
          path: "projects/other.base",
          title: "other",
          viewType: "base",
          docEpoch: 1,
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-row-path="projects/alpha.md"]')).toBeInTheDocument();
    });

    const alphaRow = container.querySelector(
      '[data-row-path="projects/alpha.md"] [data-card-surface]',
    ) as HTMLElement;
    fireEvent.click(alphaRow, { ctrlKey: true });
    expect(openNote).toHaveBeenLastCalledWith("projects/alpha.md", { mode: "tab" });
    expect(screen.queryByText(/selected/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Actions for alpha" }));
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Move to…" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("renders a full-height skeleton only after the delay threshold without flashing a zero-row status bar", async () => {
    let resolveLoad!: (value: ReturnType<typeof folderBaseResult>) => void;
    runBaseMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const { container } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-loading-folder",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    // Sub-120ms reads resolve without flashing a skeleton or zero-row bar.
    expect(container.querySelector('[data-bases-loading]')).toBeNull();
    expect(screen.queryByText(/Showing 0 rows/)).not.toBeInTheDocument();

    await waitFor(
      () => {
        const loadingEl = container.querySelector('[data-bases-loading="folder"]');
        expect(loadingEl).toBeInTheDocument();
        expect(loadingEl).toHaveClass("flex-1");
      },
      { timeout: 500 },
    );
    expect(screen.queryByText(/Showing 0 rows/)).not.toBeInTheDocument();

    resolveLoad(folderBaseResult());
    await waitFor(() => {
      expect(container.querySelector('[data-bases-loading]')).toBeNull();
      expect(screen.getByText("2 results")).toBeInTheDocument();
    });
  });
});
