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

const { openNoteIpcMock, runQueryMock, getTasksMock } = vi.hoisted(() => ({
  openNoteIpcMock: vi.fn(),
  runQueryMock: vi.fn(),
  getTasksMock: vi.fn(),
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
    },
  };
});

const noRefresh = async () => undefined;

const COLUMNS: BaseResult["columns"] = [
  { id: "file.name", name: "File name", kind: "text" },
  { id: "file.mtime", name: "Modified", kind: "date" },
];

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
    openNoteService.mockReset();
    installViewServices({
      openNote: openNoteService,
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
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
      { timeout: 5000 },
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
});
