import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installViewServices,
  previewRegistry,
  viewRegistry,
  type PreviewRenderProps,
  type ViewServices,
} from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import { clearCardPreviewCaches } from "../lib/previewCache";
import { CardsBody } from "./CardsBody";

const {
  openNoteIpcMock,
  runQueryMock,
  getTasksMock,
  createNoteMock,
  saveNoteMock,
} = vi.hoisted(() => ({
  openNoteIpcMock: vi.fn(),
  runQueryMock: vi.fn(),
  getTasksMock: vi.fn(),
  createNoteMock: vi.fn(),
  saveNoteMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      open_note: (args: { path: string }) =>
        openNoteIpcMock(args).then((value: string) => ({ ok: true, value })),
      run_query: (args: unknown) =>
        runQueryMock(args).then((value: unknown) => ({ ok: true, value })),
      get_tasks: () =>
        getTasksMock().then((value: unknown) => ({ ok: true, value })),
      create_note: (args: unknown) =>
        createNoteMock(args).then((value: unknown) => ({ ok: true, value })),
      save_note: (args: unknown) =>
        saveNoteMock(args).then(() => ({ ok: true, value: null })),
    },
  };
});

const noRefresh = async () => undefined;

const COLUMNS: BaseResult["columns"] = [
  { id: "file.name", name: "File name", kind: "text" },
  { id: "file.mtime", name: "Modified", kind: "date" },
];

function mockCardRect(el: HTMLElement, left: number, top = 16) {
  el.getBoundingClientRect = () =>
    ({
      x: left,
      y: top,
      left,
      top,
      width: 220,
      height: 264,
      right: left + 220,
      bottom: top + 264,
      toJSON: () => ({}),
    }) as DOMRect;
}

function makeRow(
  path: string,
  name: string,
  extraCells: BaseRow["cells"] = {},
  isFolder = false,
): BaseRow {
  return {
    path,
    cells: {
      "file.name": { type: "text", value: name },
      "file.mtime": { type: "datetime", value: "2026-06-01T10:00:00Z" },
      ...extraCells,
    },
    group: null,
    ...(isFolder ? { is_folder: true } : {}),
  };
}

function registerPreviewStub(type: string, extensions: string[]) {
  viewRegistry.register({
    type,
    name: type,
    extensions,
    dataMode: "text",
    component: () => null,
  });
  previewRegistry.register({
    type,
    component: ({ path, rawContent }: PreviewRenderProps) => (
      <div data-registered-preview={type}>
        {type}:{path}:{rawContent ?? ""}
      </div>
    ),
  });
}

describe("CardsBody", () => {
  const openNoteService = vi.fn();

  beforeEach(() => {
    clearCardPreviewCaches();
    openNoteIpcMock.mockReset();
    runQueryMock.mockReset();
    getTasksMock.mockReset();
    createNoteMock.mockReset();
    createNoteMock.mockResolvedValue({ path: "projects/New note.md" });
    saveNoteMock.mockReset();
    saveNoteMock.mockResolvedValue(undefined);
    openNoteService.mockReset();
    installViewServices({
      openNote: openNoteService,
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
      readPreviewText: (path: string) => openNoteIpcMock({ path }),
    } as unknown as ViewServices);

    registerPreviewStub("drawing", [".excalidraw", ".excalidraw.md"]);
    registerPreviewStub("kanban", [".kanban", ".kanban.md"]);
    registerPreviewStub("canvas", [".canvas"]);
    registerPreviewStub("calendar", [".calendar.md"]);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders a 5:6 virtualized grid for Markdown notes with stubbed async blocks and no background IPC queries", async () => {
    const longBody = Array.from({ length: 55 }, (_, i) => `Body line ${i + 1}`).join("\n");
    openNoteIpcMock.mockResolvedValue(
      [
        "---",
        "status: active",
        "---",
        "# Project Roadmap",
        "",
        "```dql",
        'TABLE file.name FROM "projects"',
        "```",
        "",
        "```tasks",
        "not done",
        "```",
        "",
        "```mermaid",
        "graph TD",
        "  A --> B",
        "```",
        "",
        longBody,
      ].join("\n"),
    );

    const rows = [
      makeRow("projects/sub", "sub", {}, true),
      makeRow("projects/roadmap.md", "roadmap"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    const noteCard = container.querySelector('[data-note-card="projects/roadmap.md"]') as HTMLElement;
    expect(noteCard).not.toBeNull();
    expect(noteCard.style.aspectRatio).toBe("5 / 6");
    expect(screen.getByText("sub")).toBeInTheDocument();
    expect(screen.getByText("roadmap")).toBeInTheDocument();

    await waitFor(
      () => {
        expect(
          noteCard.querySelector('[data-note-preview="markdown"] .cm-editor'),
        ).not.toBeNull();
      },
      { timeout: 10_000 },
    );

    // Scaled via CSS transform: scale(...)
    const scaled = noteCard.querySelector('[data-scaled-preview="true"]') as HTMLElement;
    expect(scaled.style.transform).toMatch(/^scale\(/);

    // Truncated to ~36 lines after frontmatter; line 55 is excluded.
    expect(noteCard.textContent).toContain("Project Roadmap");
    expect(noteCard.textContent).not.toContain("Body line 55");

    // Heavy async blocks stubbed without firing background IPC queries.
    expect(noteCard.querySelector('[data-thumbnail-block="dql"]')).not.toBeNull();
    expect(noteCard.querySelector('[data-thumbnail-block="tasks"]')).not.toBeNull();
    expect(noteCard.querySelector('[data-thumbnail-block="mermaid"]')).not.toBeNull();
    expect(runQueryMock).not.toHaveBeenCalled();
    expect(getTasksMock).not.toHaveBeenCalled();
  });

  it("centers image embeds inside Markdown card previews", async () => {
    openNoteIpcMock.mockResolvedValue("# IBM MainFrame\n\n![[images/mainframe.jpg]]");
    const { container } = render(
      <CardsBody
        rows={[makeRow("projects/mainframe.md", "IBM MainFrame")]}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    const card = container.querySelector('[data-note-card="projects/mainframe.md"]')!;
    await waitFor(() => {
      expect(card.querySelector(".cm-embed-media img")).not.toBeNull();
    });
    const cmEditor = card.querySelector('[data-note-preview="markdown"] .cm-editor')!;
    expect(getComputedStyle(cmEditor).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const media = card.querySelector(".cm-embed-media")!;
    expect(getComputedStyle(media).display).toBe("flex");
    expect(getComputedStyle(media).marginLeft).toBe("auto");
    expect(getComputedStyle(media).marginRight).toBe("auto");
  });

  it("renders a clean blank-note placeholder for empty Markdown notes", async () => {
    openNoteIpcMock.mockResolvedValue("---\ntitle: Empty\n---\n   \n");

    const { container } = render(
      <CardsBody
        rows={[makeRow("notes/blank.md", "blank")]}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    await waitFor(() => {
      expect(
        container.querySelector('[data-note-preview="empty"]'),
      ).not.toBeNull();
    });
    expect(screen.getByText("Empty note")).toBeInTheDocument();
  });

  it("renders cover images when imageProperty resolves a link without fetching editor content", () => {
    const rows = [
      makeRow("notes/visual.md", "visual", {
        cover: { type: "link", name: "cover.png", path: "assets/cover.png" },
      }),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageProperty="cover"
        imageAspectRatio={1.5}
        onRefresh={noRefresh}
      />,
    );

    const img = container.querySelector('[data-note-preview="cover"] img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toContain("asset://localhost/vault/assets/cover.png");
    expect(openNoteIpcMock).not.toHaveBeenCalled();
  });

  it("reuses previewRegistry inside the scaled card frame for Drawing, Kanban, Canvas, and Calendar", async () => {
    openNoteIpcMock.mockImplementation(async ({ path }: { path: string }) => `raw:${path}`);

    const rows = [
      makeRow("boards/sprint.kanban.md", "sprint"),
      makeRow("maps/arch.canvas", "arch"),
      makeRow("cal/schedule.calendar.md", "schedule"),
      makeRow("sketch/diagram.excalidraw", "diagram"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-registered-preview="kanban"]')).not.toBeNull();
      expect(container.querySelector('[data-registered-preview="canvas"]')).not.toBeNull();
      expect(container.querySelector('[data-registered-preview="calendar"]')).not.toBeNull();
      expect(container.querySelector('[data-registered-preview="drawing"]')).not.toBeNull();
    });

    expect(container.querySelector('[data-registered-preview="kanban"]')?.textContent).toContain(
      "kanban:boards/sprint.kanban.md:raw:boards/sprint.kanban.md",
    );
    expect(container.querySelector('[data-registered-preview="canvas"]')?.textContent).toContain(
      "canvas:maps/arch.canvas:raw:maps/arch.canvas",
    );
  });

  it("reuses the LRU cache when path + mtime are unchanged and invalidates when mtime changes", async () => {
    openNoteIpcMock.mockResolvedValue("# Cached v1");

    const rowV1 = makeRow("notes/cached.md", "cached", {
      "file.mtime": { type: "datetime", value: "2026-06-01T10:00:00Z" },
    });

    const { rerender } = render(
      <CardsBody rows={[rowV1]} columns={COLUMNS} imageAspectRatio={1} onRefresh={noRefresh} />,
    );

    await waitFor(() => {
      expect(openNoteIpcMock).toHaveBeenCalledTimes(1);
    });

    // Unmount and remount with identical path + mtime -> cache hit, no new IPC.
    rerender(<CardsBody rows={[]} columns={COLUMNS} imageAspectRatio={1} onRefresh={noRefresh} />);
    rerender(<CardsBody rows={[rowV1]} columns={COLUMNS} imageAspectRatio={1} onRefresh={noRefresh} />);

    expect(openNoteIpcMock).toHaveBeenCalledTimes(1);

    // Bump mtime -> cache miss, re-fetches updated note content.
    openNoteIpcMock.mockResolvedValue("# Cached v2");
    const rowV2 = makeRow("notes/cached.md", "cached", {
      "file.mtime": { type: "datetime", value: "2026-06-01T11:00:00Z" },
    });
    rerender(<CardsBody rows={[rowV2]} columns={COLUMNS} imageAspectRatio={1} onRefresh={noRefresh} />);

    await waitFor(() => {
      expect(openNoteIpcMock).toHaveBeenCalledTimes(2);
    });
  });

  it("opens note on click, opens in new tab on Cmd/Ctrl + click, and opens the action menu from the ... button", async () => {
    openNoteIpcMock.mockResolvedValue("# Hello");

    render(
      <CardsBody
        rows={[makeRow("notes/alpha.md", "alpha")]}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    const cardTitle = await screen.findByText("alpha");
    fireEvent.click(cardTitle);
    expect(openNoteService).toHaveBeenLastCalledWith("notes/alpha.md", {
      mode: "current",
    });

    fireEvent.click(cardTitle, { ctrlKey: true });
    expect(openNoteService).toHaveBeenLastCalledWith("notes/alpha.md", {
      mode: "tab",
    });

    const menuButton = screen.getByRole("button", { name: "Actions for alpha" });
    fireEvent.click(menuButton);
    // Clicking the ... menu button must not trigger card open.
    expect(openNoteService).toHaveBeenCalledTimes(2);

    const newTabItem = await screen.findByText("Open in new tab");
    fireEvent.click(newTabItem);
    expect(openNoteService).toHaveBeenLastCalledWith("notes/alpha.md", {
      mode: "tab",
    });
  });

  it("wraps cards with data-grid-card-key and skips drag when pressing action buttons or below 6px threshold", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();

    const rows = [
      makeRow("projects/sub", "sub", {}, true),
      makeRow("notes/alpha.md", "alpha"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
      />,
    );

    const folderWrapper = container.querySelector(
      '[data-grid-card-key="projects/sub"]',
    ) as HTMLElement;
    const noteWrapper = container.querySelector(
      '[data-grid-card-key="notes/alpha.md"]',
    ) as HTMLElement;
    expect(folderWrapper).not.toBeNull();
    expect(noteWrapper).not.toBeNull();
    expect(folderWrapper.style.aspectRatio).toBe("5 / 6");
    expect(noteWrapper.style.aspectRatio).toBe("5 / 6");
    expect(
      folderWrapper.querySelector('[data-folder-card="projects/sub"]'),
    ).not.toBeNull();
    expect(
      noteWrapper.querySelector('[data-note-card="notes/alpha.md"]'),
    ).not.toBeNull();

    // Movement <= 6px does not activate drag or suppress click.
    fireEvent.pointerDown(noteWrapper, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 104, clientY: 104 });
    expect(container.querySelector("[data-drag-ghost]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 104, clientY: 104 });
    fireEvent.click(screen.getByText("alpha"));
    expect(openNoteService).toHaveBeenCalledWith("notes/alpha.md", {
      mode: "current",
    });
    expect(onReorder).not.toHaveBeenCalled();

    // Dragging from the "..." action button does not start a card drag.
    const menuButton = screen.getByRole("button", { name: "Actions for alpha" });
    fireEvent.pointerDown(menuButton, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 80, clientY: 80 });
    expect(container.querySelector("[data-drag-ghost]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 80, clientY: 80 });
  });

  it("morphs from sourceRect to a skeleton miniature, hides source slot, triggers live displacement, and calls onReorder", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();

    const rows = [
      makeRow("notes/a.md", "a"),
      makeRow("notes/b.md", "b"),
      makeRow("notes/c.md", "c"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
      />,
    );

    const cardA = container.querySelector('[data-grid-card-key="notes/a.md"]') as HTMLElement;
    const cardB = container.querySelector('[data-grid-card-key="notes/b.md"]') as HTMLElement;
    const cardC = container.querySelector('[data-grid-card-key="notes/c.md"]') as HTMLElement;

    mockCardRect(cardA, 16);
    mockCardRect(cardB, 252);
    mockCardRect(cardC, 488);

    // Start drag on cardA at (50, 50) -> move over cardB at (300, 60).
    fireEvent.pointerDown(cardA, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 60 });

    const ghost = container.querySelector('[data-drag-ghost="notes/a.md"]') as HTMLElement;
    expect(ghost).not.toBeNull();
    // Initial mount frame matches sourceRect before collapsing to the miniature card.
    expect(ghost.getAttribute("data-drag-phase")).toBe("pickup");
    expect(ghost.style.transform).toContain("translate3d(16px, 16px, 0)");
    expect(ghost.textContent).toBe("");
    expect(cardA.getAttribute("data-dragging-card")).toBe("true");
    const hiddenWrapper = cardA.firstElementChild as HTMLElement;
    expect(hiddenWrapper.className).toContain("opacity-0");
    expect(hiddenWrapper.className).toContain("pointer-events-none");

    // Live slot displacement moved cardB ahead of cardA in the rendered grid.
    const liveKeys = Array.from(
      container.querySelectorAll("[data-grid-card-key]"),
    ).map((el) => el.getAttribute("data-grid-card-key"));
    expect(liveKeys).toEqual(["notes/b.md", "notes/a.md", "notes/c.md"]);

    fireEvent.pointerUp(window, { clientX: 300, clientY: 60 });

    // Reorder drops immediately unmount the mini-paper overlay (matching quiet.md).
    expect(container.querySelector('[data-drag-ghost="notes/a.md"]')).toBeNull();

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "notes/b.md",
      "notes/a.md",
      "notes/c.md",
    ]);

    // Synthetic click right after pointerup is suppressed.
    fireEvent.click(cardA);
    expect(openNoteService).not.toHaveBeenCalled();
  });

  it("keeps identical column count and gap whether a folder has subfolders or only notes", () => {
    const notesOnly = [makeRow("notes/nested/a.md", "a")];
    const withFolder = [{ ...makeRow("notes/sub", "sub"), is_folder: true }, makeRow("notes/a.md", "a")];

    const notesView = render(
      <CardsBody
        rows={notesOnly}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );
    const mixedView = render(
      <CardsBody
        rows={withFolder}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
      />,
    );

    const notesRow = notesView.container.querySelector('[role="row"]') as HTMLElement;
    const mixedRow = mixedView.container.querySelector('[role="row"]') as HTMLElement;
    expect(notesRow.style.gridTemplateColumns).toBe(mixedRow.style.gridTemplateColumns);
    expect(notesRow.style.gap).toBe("20px");
    expect(mixedRow.style.gap).toBe("20px");
  });

  it("highlights FolderCard with isDropTarget and calls onMoveToFolder when dropping a note onto a folder", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("archive", "archive", {}, true),
      makeRow("notes/alpha.md", "alpha"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const folderProjects = container.querySelector(
      '[data-grid-card-key="projects"]',
    ) as HTMLElement;
    const folderArchive = container.querySelector(
      '[data-grid-card-key="archive"]',
    ) as HTMLElement;
    const noteAlpha = container.querySelector(
      '[data-grid-card-key="notes/alpha.md"]',
    ) as HTMLElement;

    mockCardRect(folderProjects, 16);
    mockCardRect(folderArchive, 260);
    mockCardRect(noteAlpha, 504);

    // Drag noteAlpha over folderProjects -> activates magnetic drop target without displacing folder.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 540, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 80 });

    const projectsCard = container.querySelector(
      '[data-folder-card="projects"]',
    ) as HTMLElement;
    expect(projectsCard.getAttribute("data-drop-target")).toBe("true");
    expect(
      Array.from(container.querySelectorAll("[data-grid-card-key]")).map((el) =>
        el.getAttribute("data-grid-card-key"),
      ),
    ).toEqual(["projects", "archive", "notes/alpha.md"]);

    fireEvent.pointerUp(window, { clientX: 100, clientY: 80 });

    expect(onMoveToFolder).toHaveBeenCalledTimes(1);
    expect(onMoveToFolder).toHaveBeenCalledWith("notes/alpha.md", "projects");
    expect(onReorder).not.toHaveBeenCalled();
    expect(projectsCard.getAttribute("data-drop-target")).toBeNull();

    // Dragging a folder over another folder reorders instead of setting drop target.
    fireEvent.pointerDown(folderProjects, { button: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 80 });
    const archiveCard = container.querySelector(
      '[data-folder-card="archive"]',
    ) as HTMLElement;
    expect(archiveCard.getAttribute("data-drop-target")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 300, clientY: 80 });
    expect(onMoveToFolder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "archive",
      "projects",
      "notes/alpha.md",
    ]);
  });

  it("cancels drag on Escape and falls back gracefully when reorder/move callbacks are omitted", () => {
    openNoteIpcMock.mockResolvedValue("# Card");

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("notes/alpha.md", "alpha"),
      makeRow("notes/beta.md", "beta"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
      />,
    );

    const folderProjects = container.querySelector(
      '[data-grid-card-key="projects"]',
    ) as HTMLElement;
    const noteAlpha = container.querySelector(
      '[data-grid-card-key="notes/alpha.md"]',
    ) as HTMLElement;
    const noteBeta = container.querySelector(
      '[data-grid-card-key="notes/beta.md"]',
    ) as HTMLElement;

    mockCardRect(folderProjects, 16);
    mockCardRect(noteAlpha, 260);
    mockCardRect(noteBeta, 504);

    // Drag noteAlpha over noteBeta, then cancel with Escape -> restores original order.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 540, clientY: 50 });
    expect(container.querySelector("[data-drag-ghost]")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(container.querySelector("[data-dragging-card]")).toBeNull();
    expect(container.querySelector("[data-drag-ghost]")).toBeNull();
    expect(
      Array.from(container.querySelectorAll("[data-grid-card-key]")).map((el) =>
        el.getAttribute("data-grid-card-key"),
      ),
    ).toEqual(["projects", "notes/alpha.md", "notes/beta.md"]);

    // Dropping without onReorder / onMoveToFolder callbacks completes cleanly without errors.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 540, clientY: 50 });
    fireEvent.pointerUp(window, { clientX: 540, clientY: 50 });
    expect(
      Array.from(container.querySelectorAll("[data-grid-card-key]")).map((el) =>
        el.getAttribute("data-grid-card-key"),
      ),
    ).toEqual(["projects", "notes/beta.md", "notes/alpha.md"]);
  });

  it("auto-switches a non-manual sort to manual order on a reorder drop and still supports drop onto FolderCard", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("notes/alpha.md", "alpha"),
      makeRow("notes/beta.md", "beta"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder={false}
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const folderProjects = container.querySelector(
      '[data-grid-card-key="projects"]',
    ) as HTMLElement;
    const noteAlpha = container.querySelector(
      '[data-grid-card-key="notes/alpha.md"]',
    ) as HTMLElement;
    const noteBeta = container.querySelector(
      '[data-grid-card-key="notes/beta.md"]',
    ) as HTMLElement;

    mockCardRect(folderProjects, 16);
    mockCardRect(noteAlpha, 260);
    mockCardRect(noteBeta, 504);

    // A non-manual sort still emits the full visual order on drop, so the
    // owner can switch to manual order and persist the snapshot.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 540, clientY: 50 });
    fireEvent.pointerUp(window, { clientX: 540, clientY: 50 });
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "projects",
      "notes/beta.md",
      "notes/alpha.md",
    ]);
    expect(onMoveToFolder).not.toHaveBeenCalled();

    // Dragging noteAlpha over the folder centre still highlights it and moves the note.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 80 });
    expect(
      container.querySelector('[data-folder-card="projects"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBe("true");
    fireEvent.pointerUp(window, { clientX: 100, clientY: 80 });
    expect(onMoveToFolder).toHaveBeenCalledWith("notes/alpha.md", "projects");
  });

  it("reorders past a folder's outer edge instead of dropping into it", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("notes/alpha.md", "alpha"),
      makeRow("notes/beta.md", "beta"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const folderProjects = container.querySelector(
      '[data-grid-card-key="projects"]',
    ) as HTMLElement;
    const noteAlpha = container.querySelector(
      '[data-grid-card-key="notes/alpha.md"]',
    ) as HTMLElement;

    mockCardRect(folderProjects, 16);
    mockCardRect(noteAlpha, 260);

    // x=225 sits inside the folder card but outside its centre 60% zone.
    fireEvent.pointerDown(noteAlpha, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 225, clientY: 100 });
    expect(
      container.querySelector('[data-folder-card="projects"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBeNull();

    fireEvent.pointerUp(window, { clientX: 225, clientY: 100 });
    expect(onMoveToFolder).not.toHaveBeenCalled();
    expect(onReorder).toHaveBeenCalledWith([
      "notes/alpha.md",
      "projects",
      "notes/beta.md",
    ]);
  });

  it("reorders into the grid gap between cards", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();

    const rows = [
      makeRow("notes/alpha.md", "alpha"),
      makeRow("notes/beta.md", "beta"),
      makeRow("notes/gamma.md", "gamma"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
      />,
    );

    const alpha = container.querySelector('[data-grid-card-key="notes/alpha.md"]') as HTMLElement;
    const beta = container.querySelector('[data-grid-card-key="notes/beta.md"]') as HTMLElement;
    const gamma = container.querySelector('[data-grid-card-key="notes/gamma.md"]') as HTMLElement;

    mockCardRect(alpha, 16);
    mockCardRect(beta, 300);
    mockCardRect(gamma, 700);

    // x=270 is outside every card and closest to beta, so gamma lands after beta.
    fireEvent.pointerDown(gamma, { button: 0, clientX: 750, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 270, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 270, clientY: 100 });

    expect(onReorder).toHaveBeenCalledWith([
      "notes/alpha.md",
      "notes/gamma.md",
      "notes/beta.md",
    ]);
  });

  it("nests subfolders into folders while blocking descendant cycles", () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("projects/sub", "sub", {}, true),
      makeRow("archive", "archive", {}, true),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        allowReorder
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const projects = container.querySelector('[data-grid-card-key="projects"]') as HTMLElement;
    const subfolder = container.querySelector(
      '[data-grid-card-key="projects/sub"]',
    ) as HTMLElement;
    const archive = container.querySelector('[data-grid-card-key="archive"]') as HTMLElement;

    mockCardRect(projects, 16);
    mockCardRect(subfolder, 260);
    mockCardRect(archive, 504);

    // A subfolder dropped on another folder's centre nests into it.
    fireEvent.pointerDown(subfolder, { button: 0, clientX: 300, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 620, clientY: 100 });
    expect(
      container.querySelector('[data-folder-card="archive"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBe("true");
    fireEvent.pointerUp(window, { clientX: 620, clientY: 100 });
    expect(onMoveToFolder).toHaveBeenCalledWith("projects/sub", "archive");

    // projects -> projects/sub is a descendant cycle: no folder drop, reorder fallback.
    fireEvent.pointerDown(projects, { button: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(window, { clientX: 320, clientY: 100 });
    expect(
      container.querySelector('[data-folder-card="projects/sub"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBeNull();
    fireEvent.pointerUp(window, { clientX: 320, clientY: 100 });

    expect(onMoveToFolder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "projects/sub",
      "projects",
      "archive",
    ]);
  });

  it("exposes Move to… submenu for valid sibling folders in the card actions menu", async () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onMoveToFolder = vi.fn();

    const rows = [
      makeRow("projects", "projects", {}, true),
      makeRow("notes/alpha.md", "alpha"),
    ];

    render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Actions for alpha" }));
    const moveTrigger = await screen.findByRole("menuitem", { name: /Move to…/i });
    fireEvent.click(moveTrigger);
    expect(screen.queryByRole("menuitem", { name: "Rename" })).toBeNull();
    const dest = await screen.findByRole("option", { name: "projects" });
    fireEvent.click(dest);
    expect(onMoveToFolder).toHaveBeenCalledWith("notes/alpha.md", "projects");

    const alphaCard = screen
      .getByRole("button", { name: "Actions for alpha" })
      .closest('[data-grid-card-key="notes/alpha.md"]');
    expect(alphaCard).not.toBeNull();
    fireEvent.contextMenu(alphaCard!, { clientX: 120, clientY: 160 });
    expect(await screen.findByRole("menuitem", { name: /Move to…/i })).toBeInTheDocument();
  });

  it("moves a roving keyboard cursor with arrows, extends with Shift, and opens with Enter", async () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onOpenRow = vi.fn();
    const onExtendSelection = vi.fn();
    const onOpenPath = vi.fn();

    const rows = [
      makeRow("notes/a.md", "a"),
      makeRow("notes/b.md", "b"),
      makeRow("notes/c.md", "c"),
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        onOpenRow={onOpenRow}
        onOpenPath={onOpenPath}
        onExtendSelection={onExtendSelection}
      />,
    );

    const surface = (path: string) =>
      container.querySelector(
        `[data-grid-card-key="${path}"] [data-card-surface="true"]`,
      ) as HTMLElement;

    const surfaceA = surface("notes/a.md");
    const surfaceB = surface("notes/b.md");
    expect(surfaceA.tabIndex).toBe(0);
    expect(surfaceB.tabIndex).toBe(-1);

    surfaceA.focus();
    fireEvent.keyDown(surfaceA, { key: "ArrowRight" });

    await waitFor(() => expect(surfaceB).toHaveFocus());
    expect(surfaceA.tabIndex).toBe(-1);
    expect(surfaceB.tabIndex).toBe(0);

    fireEvent.keyDown(surfaceB, { key: "ArrowRight", shiftKey: true });
    await waitFor(() => expect(surface("notes/c.md")).toHaveFocus());
    expect(onExtendSelection).toHaveBeenCalledWith("notes/c.md", "notes/b.md");

    fireEvent.keyDown(surface("notes/c.md"), { key: "Enter" });
    expect(onOpenRow).toHaveBeenCalledWith(rows[2]);

    fireEvent.keyDown(surface("notes/c.md"), { key: "F10", shiftKey: true });
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeInTheDocument();
  });

  it("shows a grid drop overlay for OS files and imports Markdown into the open folder", async () => {
    const onRefresh = vi.fn(async () => undefined);

    const { container } = render(
      <CardsBody
        rows={[]}
        columns={COLUMNS}
        imageAspectRatio={1}
        folderPath="projects"
        onRefresh={onRefresh}
      />,
    );

    // The empty-folder branch still accepts OS file drops.
    const grid = container.firstElementChild as HTMLElement;
    fireEvent.dragEnter(grid, { dataTransfer: { types: ["Files"] } });
    expect(
      container.querySelector('[data-external-drop-overlay="true"]'),
    ).not.toBeNull();

    const file = new File(["# Imported"], "imported.md", {
      type: "text/markdown",
    });
    fireEvent.drop(grid, {
      dataTransfer: { types: ["Files"], files: [file] },
    });

    await waitFor(() => {
      expect(createNoteMock).toHaveBeenCalledWith({
        name: "imported",
        parent: "projects",
      });
    });
    expect(saveNoteMock).toHaveBeenCalledWith({
      path: "projects/New note.md",
      content: "# Imported",
    });
    await waitFor(() => {
      expect(
        container.querySelector('[data-external-drop-overlay="true"]'),
      ).toBeNull();
      expect(onRefresh).toHaveBeenCalled();
    });
  });

  it("threads onOpenPath into card menu Open and shows Duplicate for any non-folder file", async () => {
    openNoteIpcMock.mockResolvedValue("# Card");
    const onOpenPath = vi.fn();
    const onDuplicateRow = vi.fn();

    const rows = [
      makeRow("projects/sub", "sub", {}, true),
      makeRow("assets/diagram.pdf", "diagram"),
    ];

    render(
      <CardsBody
        rows={rows}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        onOpenPath={onOpenPath}
        onDuplicateRow={onDuplicateRow}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Actions for diagram" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    expect(onDuplicateRow).toHaveBeenCalledWith(rows[1]);

    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open" }));
    expect(onOpenPath).toHaveBeenCalledWith("folder://projects/sub", "current");
    expect(openNoteService).not.toHaveBeenCalled();
  });

  it("renders virtualized groupBy section headers and forwards drag-to-group drops with the typed value", () => {
    const onDropToGroup = vi.fn();
    const rows = [
      { ...makeRow("notes/a.md", "a"), group: "string:todo" },
      { ...makeRow("notes/b.md", "b"), group: "string:done" },
    ];
    const groups = [
      { id: "string:todo", label: "todo", count: 1, key: { type: "text" as const, value: "todo" } },
      { id: "string:done", label: "done", count: 1, key: { type: "text" as const, value: "done" } },
      { id: "null:", label: "", count: 0, key: { type: "null" as const } },
    ];

    const { container } = render(
      <CardsBody
        rows={rows}
        groups={groups}
        columns={COLUMNS}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        onDropToGroup={onDropToGroup}
      />,
    );

    const todoHeader = container.querySelector('[data-base-group="string:todo"]')!;
    const doneHeader = container.querySelector('[data-base-group="string:done"]')!;
    expect(todoHeader).toHaveTextContent("todo");
    expect(doneHeader).toHaveTextContent("done");

    const dropOn = (header: Element) =>
      fireEvent.drop(header, {
        dataTransfer: {
          getData: (type: string) =>
            type === "text/basalt-row-path" ? "notes/a.md" : "",
        },
      });

    dropOn(doneHeader);
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", "done");
    expect(onDropToGroup).not.toHaveBeenCalledWith("notes/a.md", "string:done");

    const emptyHeader = container.querySelector('[data-base-group="null:"]')!;
    dropOn(emptyHeader);
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", "");
  });

  it("edits card properties through the editor object", async () => {
    openNoteIpcMock.mockResolvedValue("");
    const apply = vi.fn().mockResolvedValue({ applied: ["notes/a.md"], rejected: [] });
    const options = vi.fn(() => ({ editorKind: "text" as const, freeText: true, values: [] }));
    const columns: BaseResult["columns"] = [
      ...COLUMNS,
      { id: "status", name: "Status", kind: "text" },
    ];
    const rows = [
      makeRow("notes/a.md", "a", { status: { type: "text", value: "draft" } }),
    ];

    render(
      <CardsBody
        rows={rows}
        columns={columns}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        editor={{ apply, options }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "published" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({
        propertyId: "status",
        rowKeys: ["notes/a.md"],
        edit: { kind: "set", value: { type: "text", value: "published" } },
      });
    });
  });

  it("adapts the layout onMutateCell callback into the editor seam", async () => {
    openNoteIpcMock.mockResolvedValue("");
    const onMutateCell = vi.fn().mockResolvedValue(undefined);
    const columns: BaseResult["columns"] = [
      ...COLUMNS,
      { id: "status", name: "Status", kind: "text" },
    ];
    const rows = [
      makeRow("notes/a.md", "a", { status: { type: "text", value: "draft" } }),
    ];

    render(
      <CardsBody
        rows={rows}
        columns={columns}
        imageAspectRatio={1}
        onRefresh={noRefresh}
        onMutateCell={onMutateCell}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "published" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onMutateCell).toHaveBeenCalledWith("notes/a.md", "status", {
        op: "set",
        value: { type: "text", value: "published" },
      });
    });
  });
});
