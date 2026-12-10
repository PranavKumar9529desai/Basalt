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
  { id: "file.name", name: "File name", kind: "text", editable: false },
  { id: "file.mtime", name: "Modified", kind: "date", editable: false },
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

function registerViewStub(
  type: string,
  extensions: string[],
  dataMode: "text" | "binary" = "text",
) {
  viewRegistry.register({
    type,
    name: type,
    extensions,
    dataMode,
    component: () => null,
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
      readPreviewText: (path: string) => openNoteIpcMock({ path }),
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
    } as unknown as ViewServices);

    // Production registers the binary asset leaf for these extensions; the
    // registry's generic "asset" answer must not hide the concrete leaf kind.
    registerViewStub(
      "asset",
      [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".pdf", ".mp4"],
      "binary",
    );
    registerViewStub("base", [".base"]);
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
    const titleContainer = titleEl.parentElement as HTMLElement;
    const previewEl = card.querySelector("[data-note-preview]") as HTMLElement;
    expect(openButton).not.toBeNull();
    expect(openButton).toHaveAttribute("data-card-surface", "true");
    // Title and preview must share the single card background without a distinct header or body surface.
    expect(card.className).toContain("bg-[var(--sat-surface-2)]");
    expect(card.className).toContain("hover:border-");
    expect(card.className).not.toContain("ring-[3px]");
    expect(titleContainer.className).not.toMatch(/\bbg-\[/);
    expect(previewEl).not.toBeNull();
    expect(previewEl.className).not.toMatch(/\bbg-\[var\(--sat-surface-1\)\]/);
    expect(openButton).toContainElement(titleEl);
    expect(openButton).toContainElement(previewEl);

    // Title precedes the preview directly in the unified surface (no separate header container).
    expect(
      titleEl.compareDocumentPosition(previewEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const icon = openButton.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveAttribute("width", "14");
    expect(icon).toHaveAttribute("height", "14");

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

  it("exposes semantic card-surface and empty-preview markers without nesting actions inside the surface button", async () => {
    openNoteIpcMock.mockResolvedValue("");

    const { container } = renderCard(makeRow("notes/silhouette.md", "Silhouette"));

    const card = container.querySelector('[data-note-card="notes/silhouette.md"]') as HTMLElement;
    expect(card).not.toBeNull();

    const openButton = screen.getByText("Silhouette").closest("button") as HTMLElement;
    expect(openButton).toHaveAttribute("data-card-surface", "true");

    const menuButton = screen.getByRole("button", { name: "Actions for Silhouette" });
    expect(menuButton).not.toHaveAttribute("data-card-surface");
    expect(openButton).not.toContainElement(menuButton);

    await waitFor(() => {
      expect(card.querySelector('[data-note-preview="empty"]')).not.toBeNull();
    });
  });

  it("renders Date modified and up to two extra properties inside data-note-card-meta outside the card-surface button", async () => {
    openNoteIpcMock.mockResolvedValue("");

    const columns: BaseResult["columns"] = [
      ...BASE_COLUMNS,
      { id: "cover", name: "Cover", kind: "text", editable: true },
      { id: "status", name: "Status", kind: "text", editable: true },
      { id: "priority", name: "Priority", kind: "text", editable: true },
      { id: "owner", name: "Owner", kind: "text", editable: true },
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

    // Date modified and up to two extra properties appear in the metadata scrim.
    const mtimeText = screen.getByText("2026-06-01 10:30");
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

    // Top-right actions button triggers onOpenMenu without triggering open.
    const menuButton = screen.getByRole("button", { name: "Actions for Meta Note" });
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

  it("renders image leaves as thumbnails through the canonical asset resolver without reading the note", () => {
    const { container } = renderCard(makeRow("media/sketch.svg", "sketch"));

    const thumbnail = container.querySelector(
      '[data-note-preview="image"] img',
    ) as HTMLImageElement | null;
    expect(thumbnail).not.toBeNull();
    expect(thumbnail?.src).toContain("asset://localhost/vault/media/sketch.svg");
    expect(thumbnail?.getAttribute("loading")).toBe("lazy");
    expect(openNoteIpcMock).not.toHaveBeenCalled();
  });

  it("renders typed icons and extension badges for PDF and base leaves without reading their bytes", () => {
    const { container: pdfContainer } = renderCard(
      makeRow("docs/paper.pdf", "paper"),
    );
    const { container: baseContainer } = renderCard(
      makeRow("data/library.base", "library"),
    );

    expect(
      pdfContainer.querySelector('[data-asset-badge="pdf"] [data-asset-extension]')
        ?.textContent,
    ).toBe("PDF");
    expect(
      baseContainer.querySelector('[data-asset-badge="base"] [data-asset-extension]')
        ?.textContent,
    ).toBe("BASE");

    for (const container of [pdfContainer, baseContainer]) {
      expect(container.querySelector("[data-asset-badge] svg")).not.toBeNull();
      expect(container.querySelector("[data-folder-blank]")).toBeNull();
    }
    expect(openNoteIpcMock).not.toHaveBeenCalled();
  });

  it("renders canvas files through the registered rich preview rather than an extension badge", async () => {
    openNoteIpcMock.mockResolvedValue('{"nodes":[]}');
    const { container } = renderCard(makeRow("maps/arch.canvas", "arch"));

    await waitFor(() => {
      expect(container.querySelector('[data-registered-preview="canvas"]')).not.toBeNull();
    });
    expect(container.querySelector("[data-asset-badge]")).toBeNull();
    expect(openNoteIpcMock).toHaveBeenCalledWith({ path: "maps/arch.canvas" });
  });

  it("keeps dedicated previews for non-Markdown leaves through NotePreview", async () => {
    openNoteIpcMock.mockImplementation(async ({ path }: { path: string }) => `raw:${path}`);

    const { container } = renderCard(makeRow("boards/sprint.kanban.md", "sprint"));
    renderCard(makeRow("cal/schedule.calendar.md", "schedule"));
    renderCard(makeRow("sketch/diagram.excalidraw", "diagram"));

    await waitFor(() => {
      expect(container.querySelector('[data-registered-preview="kanban"]')).not.toBeNull();
      expect(screen.getByText(/^calendar:/)).toBeInTheDocument();
      expect(screen.getByText(/^drawing:/)).toBeInTheDocument();
    });

    expect(container.querySelector('[data-registered-preview="kanban"]')?.textContent).toContain(
      "kanban:boards/sprint.kanban.md:raw:boards/sprint.kanban.md",
    );
  });

  it("wraps card content in UnstyledButton without icon-button SVG sizing overrides", () => {
    openNoteIpcMock.mockResolvedValue("");
    const { container } = renderCard(makeRow("sketch/diagram.excalidraw", "diagram"));

    const surface = container.querySelector<HTMLElement>('[data-card-surface="true"]');
    expect(surface).not.toBeNull();
    expect(surface?.getAttribute("data-slot")).toBe("unstyled-button");
    expect(surface?.className).not.toContain("[&_svg:not([class*='size-'])]:size-4");
  });

  it("supports inline property editing inside data-note-card-meta without triggering card open", async () => {
    openNoteIpcMock.mockResolvedValue("");
    const apply = vi.fn().mockResolvedValue({ applied: ["notes/alpha.md"], rejected: [] });
    const options = vi.fn(() => ({ editorKind: "text" as const, freeText: true, values: [] }));
    onOpen.mockReset();

    const row = makeRow("notes/alpha.md", "alpha", {
      status: { type: "text", value: "draft" },
    });
    const columns: BaseResult["columns"] = [
      ...BASE_COLUMNS,
      { id: "status", name: "Status", kind: "text", editable: true },
    ];

    render(
      <NoteCard
        row={row}
        columns={columns}
        cardWidth={200}
        mtime="2026-06-01T10:00:00Z:0"
        onOpen={onOpen}
        onOpenMenu={onOpenMenu}
        editor={{ apply, options }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    expect(onOpen).not.toHaveBeenCalled();
    expect(options).toHaveBeenCalledWith({
      propertyId: "status",
      rowKey: "notes/alpha.md",
      currentValue: { type: "text", value: "draft" },
    });

    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "published" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({
        propertyId: "status",
        rowKeys: ["notes/alpha.md"],
        edit: { kind: "set", value: { type: "text", value: "published" } },
      });
    });
  });
});
