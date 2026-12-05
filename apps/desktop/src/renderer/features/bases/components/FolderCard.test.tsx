import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseRow } from "../types";
import { FolderCard, type FolderCardProps } from "./FolderCard";

const { createNoteMock, openNoteMock, importNoteMock, saveNoteMock } = vi.hoisted(
  () => ({
    createNoteMock: vi.fn(),
    openNoteMock: vi.fn(),
    importNoteMock: vi.fn(),
    saveNoteMock: vi.fn(),
  }),
);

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
      ...original.queries,
      open_note: (args: { path: string }) =>
        openNoteMock(args).then((value: string) => ({ ok: true, value })),
      create_untitled_note: (args: unknown) =>
        createNoteMock(args).then(() => ({
          ok: true,
          value: { path: "projects/Untitled.md" },
        })),
      create_note: (args: unknown) =>
        importNoteMock(args).then(() => ({
          ok: true,
          value: { path: "projects/dropped.md" },
        })),
      save_note: (args: unknown) =>
        saveNoteMock(args).then(() => ({ ok: true, value: null })),
    },
  };
});

function folderRow(overrides: Partial<BaseRow> = {}): BaseRow {
  return {
    path: "projects",
    cells: { "file.name": { type: "text", value: "projects" } },
    group: null,
    is_folder: true,
    child_count: 0,
    preview_children: [],
    ...overrides,
  };
}

function renderFolder(
  row: BaseRow,
  extraProps: Partial<FolderCardProps> = {},
): {
  container: HTMLElement;
  onOpen: ReturnType<typeof vi.fn>;
  onOpenMenu: ReturnType<typeof vi.fn>;
} {
  const onOpen = vi.fn();
  const onOpenMenu = vi.fn();
  const { container } = render(
    <FolderCard
      row={row}
      cardWidth={220}
      onOpen={onOpen}
      onOpenMenu={onOpenMenu}
      onRefresh={async () => undefined}
      {...extraProps}
    />,
  );
  return { container, onOpen, onOpenMenu };
}

describe("FolderCard", () => {
  beforeEach(() => {
    createNoteMock.mockReset();
    createNoteMock.mockResolvedValue(undefined);
    importNoteMock.mockReset();
    importNoteMock.mockResolvedValue(undefined);
    saveNoteMock.mockReset();
    saveNoteMock.mockResolvedValue(undefined);
    openNoteMock.mockReset();
    openNoteMock.mockResolvedValue("");
    installViewServices({
      openNote: vi.fn(),
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the SVG folder silhouette back plate and clipped frosted-glass pocket without an outer rectangular box", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 2,
        preview_children: ["projects/alpha.md", "projects/beta.md"],
      }),
    );

    const cardButton = screen.getByRole("button", { name: "projects, 2 items" });
    expect(cardButton).toHaveAttribute("data-card-surface", "true");
    expect(container.querySelector("[data-folder-shape]")).not.toBeNull();
    expect(container.querySelector("[data-note-card]")).toBeNull();

    const backSvg = container.querySelector("svg[data-folder-back]");
    expect(backSvg).not.toBeNull();
    expect(backSvg?.querySelector("path")?.getAttribute("fill")).toBe(
      "var(--sat-surface-2)",
    );

    const pocket = container.querySelector("[data-folder-pocket]");
    expect(pocket).not.toBeNull();

    const clipPath = pocket?.querySelector("clipPath");
    expect(clipPath).not.toBeNull();
    expect(clipPath?.getAttribute("clipPathUnits")).toBe("objectBoundingBox");

    const glass = pocket?.querySelector("[data-folder-pocket-glass]") as HTMLElement | null;
    expect(glass).not.toBeNull();
    expect(glass?.style.clipPath).toContain(`#${clipPath?.getAttribute("id")}`);

    const specularRim = pocket?.querySelector("[data-folder-specular-rim]");
    expect(specularRim).not.toBeNull();
    expect(specularRim?.getAttribute("stroke")).toContain("--sat-text-primary");
    expect(specularRim?.getAttribute("stroke-width")).toBe("1.5");

    const backPath = container.querySelector("svg[data-folder-back] path");
    expect(backPath?.getAttribute("stroke")).toBe("var(--sat-layout-border)");
    expect(backPath?.getAttribute("class") ?? "").not.toContain(
      "group-focus-within:stroke-[var(--sat-accent-primary)]",
    );
  });

  it("renders three real child previews with the folder name and item count", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 5,
        preview_children: [
          "projects/alpha.md",
          "projects/beta.png",
          "projects/gamma.md",
        ],
      }),
    );

    expect(screen.getByText("projects")).toBeInTheDocument();
    expect(screen.getByText("5 items")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-folder-paper]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-note-preview]")).toHaveLength(3);
    expect(
      container.querySelector('[data-folder-preview-path="projects/alpha.md"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-folder-preview-path="projects/beta.png"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-folder-preview-path="projects/gamma.md"]'),
    ).not.toBeNull();
  });

  it("shows image thumbnails and typed extension badges in the fanned preview sheets", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 3,
        preview_children: [
          "projects/cover.webp",
          "projects/paper.pdf",
          "projects/library.base",
        ],
      }),
    );

    const thumbnail = container.querySelector(
      '[data-folder-preview-path="projects/cover.webp"] img',
    ) as HTMLImageElement | null;
    expect(thumbnail).not.toBeNull();
    expect(thumbnail?.src).toContain(
      "asset://localhost/vault/projects/cover.webp",
    );
    expect(
      container.querySelector(
        '[data-folder-preview-path="projects/paper.pdf"] [data-asset-badge="pdf"] [data-asset-extension]',
      )?.textContent,
    ).toBe("PDF");
    expect(
      container.querySelector(
        '[data-folder-preview-path="projects/library.base"] [data-asset-badge="base"] [data-asset-extension]',
      )?.textContent,
    ).toBe("BASE");
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(0);

    cleanup();

    const { container: canvasContainer } = renderFolder(
      folderRow({
        child_count: 1,
        preview_children: ["projects/board.canvas"],
      }),
    );
    expect(
      canvasContainer.querySelector(
        '[data-asset-badge="canvas"] [data-asset-extension]',
      )?.textContent,
    ).toBe("CANVAS");
    expect(openNoteMock).not.toHaveBeenCalled();
  });

  it("fills the remaining sheets with blanks when the folder has fewer than three children", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 1,
        preview_children: ["projects/alpha.md"],
      }),
    );

    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-folder-paper]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-note-preview]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(2);
  });

  it("renders one blank sheet and the empty-folder label for an empty folder", () => {
    const { container } = renderFolder(folderRow());

    expect(screen.getByText("Empty folder")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-folder-paper]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-note-preview]")).toHaveLength(0);
  });

  it("renders compact folder tiles for subfolder children and subfolder-only folders", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 2,
        preview_children: ["folder://projects/design", "projects/spec.md"],
      }),
    );

    const tiles = container.querySelectorAll("[data-folder-folder-tile]");
    expect(tiles).toHaveLength(1);
    expect(tiles[0]?.textContent).toContain("design");
    expect(container.querySelectorAll("[data-note-preview]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(1);

    cleanup();

    const { container: subsOnlyContainer } = renderFolder(
      folderRow({
        child_count: 2,
        preview_children: [],
      }),
    );
    expect(
      subsOnlyContainer.querySelectorAll("[data-folder-folder-tile]"),
    ).toHaveLength(2);
    expect(
      subsOnlyContainer.querySelectorAll("[data-folder-blank]"),
    ).toHaveLength(1);
  });

  it("applies magnetic paper fan and pocket highlight when isDropTarget is true while respecting reduced motion", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 3,
        preview_children: [
          "projects/alpha.md",
          "projects/beta.md",
          "projects/gamma.md",
        ],
      }),
      { isDropTarget: true },
    );

    expect(
      container.querySelector('[data-folder-card="projects"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBe("true");
    expect(
      container.querySelector('[data-folder-shape="true"]')?.getAttribute(
        "data-drop-target",
      ),
    ).toBe("true");

    const backPath = container.querySelector("svg[data-folder-back] path");
    expect(backPath?.getAttribute("stroke")).toBe("var(--sat-accent-primary)");

    const pocketRimPath = container.querySelector("svg[data-folder-pocket-rim] path");
    expect(pocketRimPath?.getAttribute("stroke")).toBe("var(--sat-accent-primary)");

    const specularRim = container.querySelector("[data-folder-specular-rim]");
    expect(specularRim?.getAttribute("stroke")).toBe("var(--sat-accent-primary)");

    const papers = Array.from(container.querySelectorAll("[data-folder-paper]"));
    expect(papers).toHaveLength(3);
    expect(
      container.querySelector('[data-folder-drop-hint="true"]')?.textContent,
    ).toBe("Move into folder");
  });

  it("re-queries the base after creating a note inside the folder", async () => {
    const onRefresh = vi.fn(async () => undefined);
    const { container } = renderFolder(
      folderRow({ child_count: 1, preview_children: ["projects/alpha.md"] }),
      { onRefresh },
    );

    fireEvent.click(screen.getByRole("button", { name: "New note in projects" }));

    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(createNoteMock).toHaveBeenCalledWith({ parent: "projects" });
    expect(container.querySelector("[data-folder-card]")).not.toBeNull();
  });

  it("accepts OS file drops and imports Markdown into the folder", async () => {
    const onRefresh = vi.fn(async () => undefined);
    const { container } = renderFolder(folderRow(), { onRefresh });

    const card = container.querySelector(
      '[data-folder-card="projects"]',
    ) as HTMLElement;
    fireEvent.dragEnter(card, { dataTransfer: { types: ["Files"] } });

    expect(card.getAttribute("data-external-drop-target")).toBe("true");
    expect(screen.getByText("Drop files to import")).toBeInTheDocument();

    const file = new File(["# Dropped"], "dropped.md", {
      type: "text/markdown",
    });
    fireEvent.drop(card, {
      dataTransfer: { types: ["Files"], files: [file] },
    });

    await waitFor(() => {
      expect(importNoteMock).toHaveBeenCalledWith({
        name: "dropped",
        parent: "projects",
      });
    });
    expect(saveNoteMock).toHaveBeenCalledWith({
      path: "projects/dropped.md",
      content: "# Dropped",
    });
    expect(onRefresh).toHaveBeenCalled();
    expect(card.getAttribute("data-external-drop-target")).toBeNull();
  });

  it("routes a plain click in place and forwards Cmd/Ctrl for a new tab", () => {
    const { onOpen, onOpenMenu } = renderFolder(
      folderRow({
        path: "projects/sub",
        cells: { "file.name": { type: "text", value: "sub" } },
        child_count: 1,
        preview_children: ["projects/sub/alpha.md"],
      }),
    );

    const card = screen.getByRole("button", { name: "sub, 1 item" });
    fireEvent.click(card);
    expect(onOpen).toHaveBeenLastCalledWith("projects/sub", expect.anything());

    fireEvent.click(card, { ctrlKey: true });
    expect(onOpen).toHaveBeenLastCalledWith("projects/sub", expect.anything());
    expect(onOpen.mock.calls).toHaveLength(2);
    expect((onOpen.mock.calls[0][1] as MouseEvent).ctrlKey).toBe(false);
    expect((onOpen.mock.calls[1][1] as MouseEvent).ctrlKey).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    expect(onOpenMenu).toHaveBeenCalledWith(
      expect.objectContaining({ path: "projects/sub" }),
      expect.anything(),
    );
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});
