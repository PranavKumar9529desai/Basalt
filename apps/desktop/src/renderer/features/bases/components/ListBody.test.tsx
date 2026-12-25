import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { deriveValueOptions } from "../lib/valueOptions";
import type { BaseResult, BaseRow } from "../types";
import { mountListBody, type NativeListBodyInput } from "./native/listBody";

function mockEditor(rows: BaseRow[]) {
  const apply = vi.fn().mockResolvedValue({ applied: [], rejected: [] });
  const mutate = vi.fn().mockResolvedValue(null);
  return {
    apply,
    mutate,
    options: (request: Omit<Parameters<typeof deriveValueOptions>[0], "rows">) =>
      deriveValueOptions({ ...request, rows }),
  };
}

const SAMPLE_ROWS: BaseRow[] = [
  {
    path: "projects/alpha.md",
    cells: {
      "file.name": { type: "text", value: "alpha" },
      "file.mtime": { type: "datetime", value: "2026-12-03T14:30:00" },
      "file.ctime": { type: "datetime", value: "2026-11-28T08:00:00" },
      status: { type: "text", value: "done" },
    },
    group: null,
  },
  {
    path: "projects/beta.md",
    cells: {
      "file.name": { type: "text", value: "beta" },
      "file.mtime": { type: "datetime", value: "2026-12-02T10:15:00" },
      "file.ctime": { type: "datetime", value: "2026-12-01T09:00:00" },
      status: { type: "text", value: "active" },
    },
    group: null,
  },
];

let cleanups: Array<() => void> = [];

function renderList(input: Partial<NativeListBodyInput> & Pick<NativeListBodyInput, "columns">) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const defaults: NativeListBodyInput = { rows: [], ...input };
  const handle = mountListBody(defaults);
  container.appendChild(handle.element);
  const current = { ...defaults };
  const update = (patch: Partial<NativeListBodyInput>) => {
    Object.assign(current, patch);
    handle.update({ ...current });
  };
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return { container, handle, update };
}

describe("ListBody", () => {
  const openNote = vi.fn();

  const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");

  beforeEach(() => {
    openNote.mockReset();
    installViewServices({ openNote } as unknown as ViewServices);
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 800,
    });
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    proto.setPointerCapture ??= () => undefined;
    proto.releasePointerCapture ??= () => undefined;
    proto.hasPointerCapture ??= () => false;
    proto.scrollIntoView ??= () => undefined;
  });

  afterEach(() => {
    for (const dispose of cleanups) dispose();
    cleanups = [];
    if (origOffsetHeight) {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
    }
    if (origOffsetWidth) {
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
    }
    cleanup();
  });

  it("renders default Title (3x flex), Date modified, and Date created columns plus custom properties", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];

    renderList({ rows: SAMPLE_ROWS, columns });

    const titleHeader = screen.getByRole("button", { name: /Sort by Title/i });
    const modifiedHeader = screen.getByRole("button", { name: /Sort by Date modified/i });
    const createdHeader = screen.getByRole("button", { name: /Sort by Date created/i });
    const statusHeader = screen.getByRole("button", { name: /Sort by Status/i });

    expect(titleHeader).toBeInTheDocument();
    expect(modifiedHeader).toBeInTheDocument();
    expect(createdHeader).toBeInTheDocument();
    expect(statusHeader).toBeInTheDocument();

    const headerGrid = titleHeader.parentElement as HTMLElement;
    expect(headerGrid.style.gridTemplateColumns).toContain("3fr");

    expect(screen.getByText("beta")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
    expect(screen.getByText("done")).toBeInTheDocument();
    expect(screen.getByText("2026-12-03 14:30")).toBeInTheDocument();
    expect(screen.getByText("2026-11-28 08:00")).toBeInTheDocument();
  });

  it("opens a note row on click and in a new tab on Cmd/Ctrl + click", () => {
    renderList({
      rows: SAMPLE_ROWS,
      columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
    });

    fireEvent.click(screen.getByText("alpha"));
    expect(openNote).toHaveBeenCalledWith("projects/alpha.md", { mode: "current" });

    fireEvent.click(screen.getByText("beta"), { ctrlKey: true });
    expect(openNote).toHaveBeenCalledWith("projects/beta.md", { mode: "tab" });
  });

  it("toggles column sort direction and shows directional chevron when header is clicked", () => {
    const onSortColumn = vi.fn();
    const { update } = renderList({
      rows: SAMPLE_ROWS,
      columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
      sort: [{ property: "file.name", direction: "asc" }],
      onSortColumn,
    });

    const titleHeader = screen.getByRole("button", { name: /Sort by Title/i });
    expect(titleHeader).toHaveAttribute("data-sort-direction", "asc");

    fireEvent.click(titleHeader);
    expect(onSortColumn).toHaveBeenCalledWith("file.name", [
      { property: "file.name", direction: "desc" },
    ]);

    update({
      sort: [{ property: "file.mtime", direction: "desc" }],
    });

    expect(screen.getByRole("button", { name: /Sort by Title/i })).not.toHaveAttribute(
      "data-sort-direction",
    );
    expect(screen.getByRole("button", { name: /Sort by Date modified/i })).toHaveAttribute(
      "data-sort-direction",
      "desc",
    );
  });

  it("renders empty state when rows are empty", () => {
    const { update } = renderList({
      rows: SAMPLE_ROWS,
      columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
    });

    update({ rows: [] });
    expect(screen.getByText("No results.")).toBeInTheDocument();
  });

  it("supports inline PropertyCell editing in list rows without opening the row", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          status: { type: "text", value: "active" },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    renderList({ rows, columns, onOpenRow, editor });

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    expect(onOpenRow).not.toHaveBeenCalled();

    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "archived" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/alpha.md"], edit: {
        kind: "set",
        value: { type: "text", value: "archived" },
      } });
    });
  });

  it("makes list cells click-to-editable and suggests tags excluding present items", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "file.tags", name: "Tags", kind: "list", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          "file.tags": {
            type: "list",
            items: [
              { type: "text", value: "work" },
              { type: "text", value: "urgent" },
            ],
          },
        },
        group: null,
      },
      {
        path: "notes/beta.md",
        cells: {
          "file.name": { type: "text", value: "beta" },
          "file.tags": {
            type: "list",
            items: [{ type: "text", value: "home" }],
          },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    renderList({ rows, columns, onOpenRow, editor });

    fireEvent.click(screen.getAllByRole("button", { name: "Edit Tags" })[0]!);
    expect(onOpenRow).not.toHaveBeenCalled();

    const input = screen.getByRole("combobox", { name: "Add to Tags" }) as HTMLInputElement;
    const listId = input.getAttribute("aria-controls");
    expect(listId).toBeTruthy();
    const listbox = document.getElementById(listId!);
    const suggestions = [...(listbox?.querySelectorAll('[role="option"]') ?? [])].map(
      (option) => option.textContent?.trim(),
    );
    expect(suggestions).toEqual(["home"]);

    fireEvent.change(input, { target: { value: "home" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "file.tags", rowKeys: ["notes/alpha.md"], edit: {
        kind: "add",
        value: { type: "text", value: "home" },
      } });
    });
  });

  it("opens a closed canonical picker for task-row status in List", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        row_id: "notes/alpha.md#1",
        line_description: "Alpha",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          status: { type: "text", value: "todo" },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    renderList({ rows, columns, onOpenRow, editor });

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    expect(onOpenRow).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Edit Status" })).toBeNull();

    expect(screen.getByRole("combobox", { name: "Edit Status" })).toHaveAttribute("aria-expanded", "true");
    const done = await screen.findByRole("option", { name: "done" });
    fireEvent.mouseMove(done);
    fireEvent.pointerDown(done);
    fireEvent.pointerUp(done);
    fireEvent.click(done);

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/alpha.md#1"], edit: {
        kind: "set",
        value: { type: "text", value: "done" },
      } });
    });
  });

  it("sizes the list from the flat total in sparse mode with placeholders for unloaded rows", () => {
    const sparseRows: Array<BaseRow | undefined> = Array.from({ length: 250 }, () => undefined);
    for (let index = 0; index < 5; index++) {
      sparseRows[index] = {
        path: `notes/row-${index}.md`,
        cells: { "file.name": { type: "text", value: `row-${index}` } },
        group: null,
      };
    }
    sparseRows[240] = {
      path: "notes/row-240.md",
      cells: { "file.name": { type: "text", value: "row-240" } },
      group: null,
    };
    const onVisibleRangeChange = vi.fn();

    const { container } = renderList({
      rows: [],
      sparseRows,
      totalCount: 250,
      columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
      onVisibleRangeChange,
    });

    expect(screen.getByText("row-0")).toBeInTheDocument();
    expect(container.querySelector("[data-list-row-placeholder]")).not.toBeNull();
    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox.style.height).toBe("8000px");
    expect(onVisibleRangeChange.mock.calls[0]![0]).toBe(0);
  });
});
