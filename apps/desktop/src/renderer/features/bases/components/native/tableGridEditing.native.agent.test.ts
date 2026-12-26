// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseColumn, BaseRow } from "../../types";
import { mountBaseTableGrid } from "./tableGrid";

const COLUMNS: BaseColumn[] = [
  { id: "file.name", name: "Name", kind: "text", editable: false },
  { id: "description", name: "Task", kind: "text", editable: true },
  { id: "status", name: "Status", kind: "text", editable: true },
];

function rows(): BaseRow[] {
  return ["a", "b", "c"].map((id) => ({
    path: `notes/${id}.md`,
    row_id: `notes/${id}.md#1`,
    group: null,
    cells: {
      "file.name": { type: "text", value: `Note ${id}` },
      description: { type: "text", value: `Task ${id}` },
      status: { type: "text", value: "todo" },
    },
  }));
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("table grid standard selection and multi-row editing", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("focuses on click, edits on double click, and fans edits across selected rows except identity", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const data = rows();
    let selectedPaths: string[] = [];
    const apply = vi.fn(async () => ({ applied: ["a"], rejected: [] }));
    const editor = {
      apply,
      mutate: async () => null,
      options: () => ({ editorKind: "text" as const, values: [], freeText: true }),
    };
    const buildInput = () => ({
      rows: data,
      groups: [],
      columns: COLUMNS,
      gridTemplateColumns: "120px 160px 120px",
      identityProperty: "description",
      selectedPaths,
      onClearRowSelection: () => {
        selectedPaths = [];
        handle.update(buildInput());
      },
      onSelectAllRows: () => {
        selectedPaths = data.map((row) => row.row_id ?? row.path);
        handle.update(buildInput());
      },
      onToggleRowSelection: (key: string, shift: boolean) => {
        selectedPaths = shift
          ? [...new Set([...selectedPaths, key])]
          : selectedPaths.includes(key)
            ? selectedPaths.filter((item) => item !== key)
            : [...selectedPaths, key];
        handle.update(buildInput());
      },
      onRowClick: vi.fn(),
      onRefresh: vi.fn(async () => {}),
      editor,
    });
    const handle = mountBaseTableGrid(container, buildInput(), container);

    const statusCellA = () =>
      container.querySelector<HTMLElement>(
        '[data-table-row="notes/a.md"] [data-cell="status"]',
      )!;
    statusCellA().querySelector<HTMLButtonElement>("button")!.click();
    expect(handle.getEditingCell()).toBeNull();
    expect(handle.getFocusCell()).toEqual({ rowIndex: 0, colIndex: 2 });

    statusCellA().querySelector<HTMLButtonElement>("button")!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(handle.getEditingCell()).toEqual({ rowIndex: 0, colIndex: 2 });
    await flush();
    const statusInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Status"]',
    )!;
    statusInput.value = "done";
    statusInput.dispatchEvent(new Event("input", { bubbles: true }));
    statusInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(apply).toHaveBeenCalledWith({
      propertyId: "status",
      rowKeys: ["notes/a.md#1"],
      edit: { kind: "set", value: { type: "text", value: "done" } },
    });

    const rowA = container.querySelector<HTMLElement>('[data-table-row="notes/a.md"]')!;
    rowA.querySelector<HTMLButtonElement>('[data-cell="status"] button')!
      .dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    const rowB = container.querySelector<HTMLElement>('[data-table-row="notes/b.md"]')!;
    rowB.querySelector<HTMLButtonElement>('[data-cell="status"] button')!
      .dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    expect(selectedPaths).toEqual(["notes/a.md#1", "notes/b.md#1"]);

    statusCellA().querySelector<HTMLButtonElement>("button")!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await flush();
    const statusInput2 = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Status"]',
    )!;
    statusInput2.value = "blocked";
    statusInput2.dispatchEvent(new Event("input", { bubbles: true }));
    statusInput2.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(apply).toHaveBeenLastCalledWith({
      propertyId: "status",
      rowKeys: ["notes/a.md#1", "notes/b.md#1"],
      edit: { kind: "set", value: { type: "text", value: "blocked" } },
    });

    const descriptionCellA = container.querySelector<HTMLElement>(
      '[data-table-row="notes/a.md"] [data-cell="description"]',
    )!;
    descriptionCellA.querySelector<HTMLButtonElement>("button")!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await flush();
    const descriptionInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Task"]',
    )!;
    descriptionInput.value = "Task A2";
    descriptionInput.dispatchEvent(new Event("input", { bubbles: true }));
    descriptionInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(apply).toHaveBeenLastCalledWith({
      propertyId: "description",
      rowKeys: ["notes/a.md#1"],
      edit: { kind: "set", value: { type: "text", value: "Task A2" } },
    });

    const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
    grid.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }),
    );
    expect(selectedPaths).toEqual(["notes/a.md#1", "notes/b.md#1", "notes/c.md#1"]);
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(selectedPaths).toEqual([]);

    handle.destroy();
  });

  it("closes the active editor on scroll and fans Space and Delete across selected rows", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const data = rows();
    let selectedPaths = ["notes/a.md#1", "notes/b.md#1"];
    const apply = vi.fn(async () => ({ applied: [], rejected: [] }));
    const mutate = vi.fn(async () => null);
    const editor = {
      apply,
      mutate,
      options: () => ({ editorKind: "text" as const, values: [], freeText: true }),
    };
    const handle = mountBaseTableGrid(
      container,
      {
        rows: data,
        groups: [],
        columns: COLUMNS,
        gridTemplateColumns: "120px 160px 120px",
        identityProperty: "description",
        selectedPaths,
        onToggleRowSelection: (key: string) => {
          selectedPaths = selectedPaths.includes(key)
            ? selectedPaths.filter((item) => item !== key)
            : [...selectedPaths, key];
        },
        onRowClick: vi.fn(),
        onRefresh: vi.fn(async () => {}),
        editor,
      },
      container,
    );

    const statusCellA = container.querySelector<HTMLElement>(
      '[data-table-row="notes/a.md"] [data-cell="status"]',
    )!;
    statusCellA.querySelector<HTMLButtonElement>("button")!
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(handle.getEditingCell()).toEqual({ rowIndex: 0, colIndex: 2 });
    const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
    grid.dispatchEvent(new Event("scroll"));
    expect(handle.getEditingCell()).toBeNull();

    statusCellA.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    grid.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
    );
    expect(apply).toHaveBeenLastCalledWith({
      propertyId: "status",
      rowKeys: ["notes/a.md#1", "notes/b.md#1"],
      edit: { kind: "set", value: { type: "text", value: "in_progress" } },
    });

    grid.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }),
    );
    expect(apply).toHaveBeenLastCalledWith({
      propertyId: "status",
      rowKeys: ["notes/a.md#1", "notes/b.md#1"],
      edit: { kind: "clear" },
    });
    handle.destroy();
  });

  it("preserves multi-row selection across click+dblclick on a selected row and clears when clicking an unselected row", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const data = rows();
    const onClearRowSelection = vi.fn();
    const editor = {
      apply: vi.fn(async () => ({ applied: [], rejected: [] })),
      mutate: vi.fn(async () => null),
      options: () => ({
        editorKind: "select" as const,
        values: [
          { value: "todo", label: "todo" },
          { value: "done", label: "done" },
        ],
        freeText: false,
      }),
    };
    const handle = mountBaseTableGrid(
      container,
      {
        rows: data,
        groups: [],
        columns: COLUMNS,
        gridTemplateColumns: "120px 160px 120px",
        identityProperty: "description",
        selectedPaths: ["notes/a.md#1", "notes/b.md#1"],
        onClearRowSelection,
        onRowClick: vi.fn(),
        onRefresh: vi.fn(async () => {}),
        editor,
      },
      container,
    );

    const statusCellA = container.querySelector<HTMLElement>(
      '[data-table-row="notes/a.md"] [data-cell="status"]',
    )!;
    // Browser dblclick sequence: click, click, dblclick on an already-selected row
    statusCellA.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    statusCellA.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    statusCellA.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 }));
    expect(onClearRowSelection).not.toHaveBeenCalled();
    expect(handle.getEditingCell()).toEqual({ rowIndex: 0, colIndex: 2 });

    // Plain click on an unselected row (notes/c.md#1) clears multi-row selection
    const statusCellC = container.querySelector<HTMLElement>(
      '[data-table-row="notes/c.md"] [data-cell="status"]',
    )!;
    statusCellC.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onClearRowSelection).toHaveBeenCalledTimes(1);
    handle.destroy();
  });
});
