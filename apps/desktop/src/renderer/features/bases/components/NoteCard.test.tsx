import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installViewServices,
  previewRegistry,
  viewRegistry,
  type PreviewRenderProps,
  type ViewServices,
} from "@workspace/views";
import { clearCardPreviewCaches } from "../lib/previewCache";
import type { BaseResult, BaseRow } from "../types";
import { NoteCard } from "./NoteCard";

const { openNoteIpcMock } = vi.hoisted(() => ({
  openNoteIpcMock: vi.fn(),
}));

// The miniature editor core is covered by CardsBody.test.tsx; stub the host here
// so this card-frame test does not duplicate the expensive CodeMirror mount.
vi.mock("../lib/markdownThumbnail", () => ({
  mountMarkdownThumbnail: (
    host: HTMLElement,
    options: { doc: string },
  ) => {
    host.textContent = options.doc;
    return () => {
      host.textContent = "";
    };
  },
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      open_note: (args: { path: string }) =>
        openNoteIpcMock(args).then((value: string) => ({ ok: true, value })),
    },
  };
});

const BASE_COLUMNS: BaseResult["columns"] = [
  { id: "file.name", name: "File name", kind: "text" },
  { id: "file.mtime", name: "Modified", kind: "date" },
];

function makeRow(
  path: string,
  name: string,
  extraCells: BaseRow["cells"] = {},
): BaseRow {
  return {
    path,
    cells: {
      "file.name": { type: "text", value: name },
      "file.mtime": { type: "datetime", value: "2026-06-01T10:00:00Z" },
      ...extraCells,
    },
    group: null,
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

function renderCard(
  row: BaseRow,
  options: {
    columns?: BaseResult["columns"];
    imageProperty?: string;
    mtime?: string;
  } = {},
) {
  return render(
    <NoteCard
      row={row}
      columns={options.columns ?? BASE_COLUMNS}
      cardWidth={200}
      mtime={options.mtime ?? "2026-06-01T10:00:00Z:0"}
      imageProperty={options.imageProperty}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
    />,
  );
}

const onOpen = vi.fn();
const onOpenMenu = vi.fn();

describe("NoteCard", () => {
  beforeEach(() => {
    clearCardPreviewCaches();
    openNoteIpcMock.mockReset();
    onOpen.mockReset();
    onOpenMenu.mockReset();
    installViewServices({
      openNote: vi.fn(),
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

  it("renders the title and muted type icon inline inside the unified card face above the preview without a header box", async () => {
    openNoteIpcMock.mockResolvedValue("# First block\n\nBody paragraph");

    const row = makeRow("notes/sheet.md", "Paper Sheet");
    const { container } = renderCard(row);

    const card = container.querySelector('[data-note-card="notes/sheet.md"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.querySelector("[data-note-card-header]")).toBeNull();

    const titleEl = screen.getByText("Paper Sheet");
    const openButton = titleEl.closest("button") as HTMLElement;
    const previewEl = card.querySelector("[data-note-preview]") as HTMLElement;
    expect(openButton).not.toBeNull();
    expect(previewEl).not.toBeNull();
    expect(openButton).toContainElement(titleEl);
    expect(openButton).toContainElement(previewEl);

    // Title precedes the preview directly in the unified surface (no separate header container).
    expect(
      titleEl.compareDocumentPosition(previewEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Title uses bold sat-type-body with a 2-line clamp and muted 14px type icon.
    expect(titleEl).toHaveClass(
      "sat-type-body",
      "font-bold",
      "line-clamp-2",
      "text-[var(--sat-text-primary)]",
    );
    const icon = openButton.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("width", "14");
    expect(icon).toHaveAttribute("height", "14");

    // No permanent bottom border-t footer strip remains inside the open button.
    expect(openButton.querySelector(".border-t")).toBeNull();

    // Clicking the card surface opens the note without triggering the action menu.
    fireEvent.click(openButton);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("notes/sheet.md", expect.any(Object));
    expect(onOpenMenu).not.toHaveBeenCalled();

    // The preview begins at the note's first block, directly under the title.
    await waitFor(() => {
      const markdownPreview = card.querySelector(
        '[data-note-preview="markdown"]',
      ) as HTMLElement | null;
      expect(markdownPreview).not.toBeNull();
      expect(markdownPreview?.textContent).toContain("First block");
    });
    expect(card.querySelector('[data-scaled-preview="true"]')).not.toBeNull();
  });

  it("uses a single 5:6 paper surface with quiet shadow elevation lift on hover and no accent border flash", async () => {
    openNoteIpcMock.mockResolvedValue("");

    const { container } = renderCard(makeRow("notes/silhouette.md", "Silhouette"));

    const card = container.querySelector('[data-note-card="notes/silhouette.md"]') as HTMLElement;
    expect(card.style.aspectRatio).toBe("5 / 6");
    expect(card).toHaveClass(
      "rounded-[var(--sat-radius-xl)]",
      "border",
      "border-[var(--sat-layout-border)]",
      "bg-[var(--sat-surface-1)]",
      "shadow-[var(--sat-shadow-md)]",
      "hover:-translate-y-0.5",
      "hover:shadow-[var(--sat-shadow-lg)]",
      "motion-reduce:transition-none",
      "motion-reduce:hover:translate-y-0",
    );
    expect(card).not.toHaveClass("hover:border-[var(--sat-accent-primary)]");
    expect(card).not.toHaveClass("focus-within:border-[var(--sat-accent-primary)]");

    const openButton = screen.getByText("Silhouette").closest("button") as HTMLElement;
    expect(openButton).toHaveClass(
      "rounded-[var(--sat-radius-xl)]",
      "focus-visible:ring-inset",
    );

    await waitFor(() => {
      expect(card.querySelector('[data-note-preview="empty"]')).not.toBeNull();
    });
  });

  it("renders Date modified and up to two extra properties in a hover/focus bottom scrim overlay without altering resting height", async () => {
    openNoteIpcMock.mockResolvedValue("");

    const columns: BaseResult["columns"] = [
      ...BASE_COLUMNS,
      { id: "cover", name: "Cover", kind: "text" },
      { id: "status", name: "Status", kind: "text" },
      { id: "priority", name: "Priority", kind: "text" },
      { id: "owner", name: "Owner", kind: "text" },
    ];
    const row = makeRow("notes/meta.md", "Meta Note", {
      "file.mtime": { type: "datetime", value: "2026-06-01T10:30:00Z" },
      cover: { type: "link", name: "cover.png", path: "assets/cover.png" },
      status: { type: "text", value: "active" },
      priority: { type: "text", value: "high" },
      owner: { type: "text", value: "alice" },
    });

    const { container } = renderCard(row, {
      columns,
      imageProperty: "cover",
      mtime: "2026-06-01T10:30:00Z:0",
    });

    const card = container.querySelector('[data-note-card="notes/meta.md"]') as HTMLElement;
    const metaScrim = card.querySelector("[data-note-card-meta]") as HTMLElement;
    expect(metaScrim).not.toBeNull();
    expect(metaScrim).toHaveClass(
      "pointer-events-none",
      "absolute",
      "inset-x-0",
      "bottom-0",
      "opacity-0",
      "group-hover:opacity-100",
      "group-focus-within:opacity-100",
    );

    // Date modified and up to two extra properties appear in sat-type-micro.
    const mtimeText = screen.getByText("2026-06-01 10:30");
    expect(mtimeText).toHaveClass("sat-type-micro");
    expect(metaScrim).toContainElement(mtimeText);
    expect(metaScrim.textContent).toContain("Status:");
    expect(metaScrim.textContent).toContain("active");
    expect(metaScrim.textContent).toContain("Priority:");
    expect(metaScrim.textContent).toContain("high");
    expect(metaScrim.textContent).not.toContain("Owner:");
    expect(metaScrim.textContent).not.toContain("alice");

    // Metadata is not inside the resting open-card button flow.
    const openButton = screen.getByText("Meta Note").closest("button") as HTMLElement;
    expect(openButton).not.toContainElement(metaScrim);

    // Top-right actions button stays hover/focus only and does not trigger open.
    const menuButton = screen.getByRole("button", { name: "Actions for Meta Note" });
    expect(menuButton).toHaveClass(
      "opacity-0",
      "group-hover:opacity-100",
      "group-focus-within:opacity-100",
    );
    fireEvent.click(menuButton);
    expect(onOpenMenu).toHaveBeenCalledWith(row, menuButton);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("still renders a configured cover-image property in place of the preview", () => {
    const row = makeRow("notes/visual.md", "visual", {
      cover: { type: "link", name: "cover.png", path: "assets/cover.png" },
    });

    const { container } = renderCard(row, { imageProperty: "cover" });

    const img = container.querySelector('[data-note-preview="cover"] img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toContain("asset://localhost/vault/assets/cover.png");
    expect(openNoteIpcMock).not.toHaveBeenCalled();
  });

  it("keeps the blank-page placeholder for empty notes", async () => {
    openNoteIpcMock.mockResolvedValue("---\ntitle: Empty\n---\n   \n");

    const { container } = renderCard(makeRow("notes/blank.md", "blank"));

    await waitFor(() => {
      expect(container.querySelector('[data-note-preview="empty"]')).not.toBeNull();
    });
    expect(screen.getByText("Empty note")).toBeInTheDocument();
  });

  it("keeps dedicated previews for non-Markdown leaves through NotePreview", async () => {
    openNoteIpcMock.mockImplementation(async ({ path }: { path: string }) => `raw:${path}`);

    const { container } = renderCard(makeRow("boards/sprint.kanban.md", "sprint"));
    renderCard(makeRow("maps/arch.canvas", "arch"));
    renderCard(makeRow("cal/schedule.calendar.md", "schedule"));
    renderCard(makeRow("sketch/diagram.excalidraw", "diagram"));

    await waitFor(() => {
      expect(container.querySelector('[data-registered-preview="kanban"]')).not.toBeNull();
      expect(screen.getByText(/^canvas:/)).toBeInTheDocument();
      expect(screen.getByText(/^calendar:/)).toBeInTheDocument();
      expect(screen.getByText(/^drawing:/)).toBeInTheDocument();
    });

    expect(container.querySelector('[data-registered-preview="kanban"]')?.textContent).toContain(
      "kanban:boards/sprint.kanban.md:raw:boards/sprint.kanban.md",
    );
  });
});
