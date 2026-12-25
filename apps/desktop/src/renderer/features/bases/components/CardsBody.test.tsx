import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import { mountCardsBody, type NativeCardsBodyInput } from "./native/cardsBody";

const COLUMNS: BaseResult["columns"] = [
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

let cleanups: Array<() => void> = [];

function renderCards(input: Partial<NativeCardsBodyInput> & Pick<NativeCardsBodyInput, "columns">) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountCardsBody({
    rows: [],
    imageAspectRatio: 1,
    ...input,
  });
  container.appendChild(handle.element);
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return { container, handle };
}

describe("CardsBody", () => {
  const openNoteService = vi.fn();

  beforeEach(() => {
    openNoteService.mockReset();
    installViewServices({
      openNote: openNoteService,
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    for (const dispose of cleanups) dispose();
    cleanups = [];
    cleanup();
  });

  it("renders a virtualized grid of note cards with titles and no preview fallback", () => {
    const rows = [
      makeRow("projects/roadmap.md", "roadmap"),
      makeRow("projects/alpha.md", "alpha"),
    ];

    const { container } = renderCards({ rows, columns: COLUMNS, imageAspectRatio: 1 });

    const noteCard = container.querySelector('[data-note-card="projects/roadmap.md"]') as HTMLElement;
    expect(noteCard).not.toBeNull();
    expect(noteCard.style.aspectRatio).toBe("5 / 6");
    expect(screen.getByText("roadmap")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(container.querySelector("[data-note-preview]")).toBeNull();
    expect(container.querySelector("[data-folder-card]")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders cover images when imageProperty resolves a link", () => {
    const rows = [
      makeRow("notes/visual.md", "visual", {
        cover: { type: "link", name: "cover.png", path: "assets/cover.png" },
      }),
    ];

    const { container } = renderCards({
      rows,
      columns: COLUMNS,
      imageProperty: "cover",
      imageAspectRatio: 1.5,
    });

    const img = container.querySelector('[data-note-card-cover="true"] img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toContain("asset://localhost/vault/assets/cover.png");
  });

  it("opens a note on click and in a new tab on Cmd/Ctrl + click", async () => {
    renderCards({ rows: [makeRow("notes/alpha.md", "alpha")], columns: COLUMNS, imageAspectRatio: 1 });

    const cardTitle = await screen.findByText("alpha");
    fireEvent.click(cardTitle);
    expect(openNoteService).toHaveBeenLastCalledWith("notes/alpha.md", { mode: "current" });

    fireEvent.click(cardTitle, { ctrlKey: true });
    expect(openNoteService).toHaveBeenLastCalledWith("notes/alpha.md", { mode: "tab" });
  });

  it("shows No results for empty rows", () => {
    renderCards({ rows: [], columns: COLUMNS, imageAspectRatio: 1 });
    expect(screen.getByText("No results.")).toBeInTheDocument();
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

    const { container } = renderCards({
      rows,
      groups,
      columns: COLUMNS,
      imageAspectRatio: 1,
      onDropToGroup,
    });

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
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", { type: "text", value: "done" });
    expect(onDropToGroup).not.toHaveBeenCalledWith("notes/a.md", "string:done");

    const emptyHeader = container.querySelector('[data-base-group="null:"]')!;
    dropOn(emptyHeader);
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", { type: "null" });
  });

  it("edits card properties through the editor object", async () => {
    const apply = vi.fn().mockResolvedValue({ applied: ["notes/a.md"], rejected: [] });
    const options = vi.fn(() => ({ editorKind: "text" as const, freeText: true, values: [] }));
    const columns: BaseResult["columns"] = [
      ...COLUMNS,
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows = [makeRow("notes/a.md", "a", { status: { type: "text", value: "draft" } })];

    renderCards({ rows, columns, imageAspectRatio: 1, editor: { apply, options } });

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

  it("sizes the grid from the flat total in sparse mode and loads visible ranges", () => {
    const sparseRows: Array<BaseRow | undefined> = Array.from({ length: 300 }, () => undefined);
    for (let index = 0; index < 6; index++) {
      sparseRows[index] = makeRow(`notes/row-${index}.md`, `row-${index}`);
    }
    sparseRows[240] = makeRow("notes/row-240.md", "row-240");
    const onVisibleRangeChange = vi.fn();

    const { container } = renderCards({
      rows: [],
      sparseRows,
      totalCount: 300,
      columns: COLUMNS,
      imageAspectRatio: 1,
      onVisibleRangeChange,
    });

    expect(screen.getByText("row-0")).toBeInTheDocument();
    expect(container.querySelector("[data-base-row-placeholder]")).not.toBeNull();
    const spacer = container.querySelector('[role="grid"] > div') as HTMLElement;
    // 100 card rows at the default stride, not the 40 rows six loaded
    // cards (or one 120-row page) would produce.
    expect(Number.parseFloat(spacer.style.height)).toBeGreaterThan(20000);
    expect(onVisibleRangeChange.mock.calls[0]![0]).toBe(0);
  });
});
