import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseRow } from "../types";
import { FolderCard } from "./FolderCard";

const { createNoteMock } = vi.hoisted(() => ({ createNoteMock: vi.fn() }));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      ...original.queries,
      create_untitled_note: (args: unknown) =>
        createNoteMock(args).then(() => ({
          ok: true,
          value: { path: "projects/Untitled.md" },
        })),
    },
  };
});

vi.mock("./NotePreview", () => ({
  NotePreview: ({ path }: { path: string }) => (
    <div data-note-preview-stub={path} />
  ),
}));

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

function renderFolder(row: BaseRow): {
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
    />,
  );
  return { container, onOpen, onOpenMenu };
}

describe("FolderCard", () => {
  beforeEach(() => {
    createNoteMock.mockReset();
    createNoteMock.mockResolvedValue(undefined);
    installViewServices({
      openNote: vi.fn(),
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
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
    expect(container.querySelectorAll("[data-note-preview-stub]")).toHaveLength(3);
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

  it("fills the remaining sheets with blanks when the folder has one child", () => {
    const { container } = renderFolder(
      folderRow({
        child_count: 1,
        preview_children: ["projects/alpha.md"],
      }),
    );

    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-folder-paper]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-note-preview-stub]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(2);
  });

  it("renders one blank sheet and the empty-folder label for an empty folder", () => {
    const { container } = renderFolder(folderRow());

    expect(screen.getByText("Empty folder")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-folder-paper]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-folder-blank]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-note-preview-stub]")).toHaveLength(0);
  });

  it("re-queries the base after creating a note inside the folder", async () => {
    const onRefresh = vi.fn(async () => undefined);
    const { container } = render(
      <FolderCard
        row={folderRow({ child_count: 1, preview_children: ["projects/alpha.md"] })}
        cardWidth={220}
        onOpen={vi.fn()}
        onOpenMenu={vi.fn()}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "New note in projects" }));

    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(createNoteMock).toHaveBeenCalledWith({ parent: "projects" });
    expect(container.querySelector("[data-folder-card]")).not.toBeNull();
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
