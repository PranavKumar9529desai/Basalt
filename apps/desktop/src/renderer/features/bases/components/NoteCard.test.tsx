import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import { mountNoteCard, type NoteCardEditor } from "./native/noteCard";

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

const onOpen = vi.fn();
let cleanups: Array<() => void> = [];

function renderCard(
  row: BaseRow,
  options: {
    columns?: BaseResult["columns"];
    imageProperty?: string;
    editor?: NoteCardEditor;
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountNoteCard({
    row,
    columns: options.columns ?? BASE_COLUMNS,
    imageProperty: options.imageProperty,
    onOpen: (path, event) => onOpen(path, event),
    editor: options.editor,
  });
  container.appendChild(handle.element);
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return { container, handle };
}

describe("NoteCard", () => {
  beforeEach(() => {
    onOpen.mockReset();
    installViewServices({
      openNote: vi.fn(),
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    for (const dispose of cleanups) dispose();
    cleanups = [];
    cleanup();
  });

  it("renders the title and type icon inline in the unified card face without a preview fallback", () => {
    const row = makeRow("notes/sheet.md", "Paper Sheet");
    const { container } = renderCard(row);

    const card = container.querySelector('[data-note-card="notes/sheet.md"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.querySelector("[data-note-card-header]")).toBeNull();
    expect(card.querySelector("[data-note-preview]")).toBeNull();
    expect(card.querySelector("img")).toBeNull();

    const titleEl = screen.getByText("Paper Sheet");
    const openButton = titleEl.closest("button") as HTMLElement;
    expect(openButton).not.toBeNull();
    expect(openButton).toHaveAttribute("data-card-surface", "true");
    expect(card.className).toContain("bg-[var(--sat-surface-2)]");
    expect(card.className).not.toContain("ring-[3px]");

    const icon = openButton.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveAttribute("width", "14");
    expect(icon).toHaveAttribute("height", "14");

    fireEvent.click(openButton);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("notes/sheet.md", expect.any(Object));
  });

  it("renders a configured cover image property as an image", () => {
    const row = makeRow("notes/visual.md", "visual", {
      cover: { type: "link", name: "cover.png", path: "assets/cover.png" },
    });

    const { container } = renderCard(row, { imageProperty: "cover" });

    const img = container.querySelector('[data-note-card-cover="true"] img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toContain("asset://localhost/vault/assets/cover.png");
  });

  it("without a cover image, renders a clean compact property card with no preview fallback", () => {
    const columns: BaseResult["columns"] = [
      ...BASE_COLUMNS,
      { id: "status", name: "Status", kind: "text", editable: true },
      { id: "priority", name: "Priority", kind: "text", editable: true },
      { id: "owner", name: "Owner", kind: "text", editable: true },
    ];
    const row = makeRow("notes/meta.md", "Meta Note", {
      "file.mtime": { type: "datetime", value: "2026-06-01T10:30:00Z" },
      status: { type: "text", value: "active" },
      priority: { type: "text", value: "high" },
      owner: { type: "text", value: "alice" },
    });

    const { container } = renderCard(row, { columns });

    const card = container.querySelector('[data-note-card="notes/meta.md"]') as HTMLElement;
    expect(card.querySelector("[data-note-preview]")).toBeNull();
    expect(card.querySelector("img")).toBeNull();
    expect(card.textContent).not.toContain("Empty note");

    const meta = card.querySelector("[data-note-card-meta]") as HTMLElement;
    expect(meta).not.toBeNull();
    expect(screen.getByText("2026-06-01 10:30")).toBeInTheDocument();
    expect(meta.textContent).toContain("Status:");
    expect(meta.textContent).toContain("active");
    expect(meta.textContent).toContain("Priority:");
    expect(meta.textContent).toContain("high");
    expect(meta.textContent).not.toContain("Owner:");
    expect(meta.textContent).not.toContain("alice");

    const openButton = screen.getByText("Meta Note").closest("button") as HTMLElement;
    expect(openButton).not.toContainElement(meta);
  });

  it("supports inline property editing inside the meta area without triggering card open", async () => {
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

    renderCard(row, { columns, editor: { apply, options } });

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

  it("renders the card surface as a native button", () => {
    const { container } = renderCard(makeRow("notes/alpha.md", "alpha"));
    const surface = container.querySelector<HTMLElement>('[data-card-surface="true"]');
    expect(surface).not.toBeNull();
    expect(surface?.tagName).toBe("BUTTON");
  });
});
