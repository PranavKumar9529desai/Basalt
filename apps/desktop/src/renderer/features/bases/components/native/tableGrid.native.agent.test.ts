// @vitest-environment jsdom
/**
 * Proof-slice agent & behavioral verification for native BaseTableGrid
 * (T38 / #637): virtualization over @tanstack/virtual-core, keyboard
 * navigation, row-identity coordinate remap across refreshes, inline editing
 * with focus preservation, header sorting, Alt+Arrow column reorder,
 * context menu agent parity, and clean disposal.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseColumn, BaseRow } from "../../types";
import { mountBaseTableGrid } from "./tableGrid";

const COLUMNS: BaseColumn[] = [
  { id: "file.name", name: "Name", kind: "text", editable: false },
  { id: "status", name: "Status", kind: "text", editable: true },
  { id: "done", name: "Done", kind: "bool", editable: true },
];

function makeRows(count: number): BaseRow[] {
  return Array.from({ length: count }, (_, i) => ({
    path: `notes/note-${i}.md`,
    group: null,
    cells: {
      "file.name": { type: "text", value: `Note ${i}` },
      status: { type: "text", value: i % 2 === 0 ? "todo" : "done" },
      done: { type: "checkbox", value: i % 2 === 1 },
    },
  }));
}

describe("native BaseTableGrid proof slice", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("virtualizes 500 rows, navigates by keyboard, preserves identity on refresh, edits inline, and disposes cleanly", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);

    const rows = makeRows(500);
    const onSortColumn = vi.fn();
    const onReorderColumns = vi.fn();
    const onRowClick = vi.fn();
    const onRefresh = vi.fn(async () => {});
    const apply = vi.fn(async () => ({ applied: ["notes/note-1.md"], rejected: [] }));

    const handle = mountBaseTableGrid(
      container,
      {
        rows,
        groups: [],
        columns: COLUMNS,
        gridTemplateColumns: "200px 120px 80px",
        onSortColumn,
        onReorderColumns,
        onRowClick,
        onRefresh,
        editor: {
          apply,
          mutate: async () => null,
          options: () => ({ editorKind: "text", values: [], freeText: true }),
        },
      },
      container,
    );

    const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
    expect(grid).not.toBeNull();
    // Virtualized: mounts only the visible window, not all 500 rows.
    const mountedCount = container.querySelectorAll("[data-table-row]").length;
    expect(mountedCount).toBeGreaterThan(0);
    expect(mountedCount).toBeLessThan(60);

    // Header sort via agent button.
    const sortBtn = agent
      .snapshot()
      .find((entry) => entry.component === "button" && entry.label === "Sort by Status");
    expect(sortBtn).toBeDefined();
    await agent.act({ steps: [{ ref: sortBtn!.ref, action: "press" }] });
    expect(onSortColumn).toHaveBeenCalledWith("status", [
      { property: "status", direction: "asc" },
    ]);

    // Alt+ArrowRight reorders column.
    const nameSortBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sort by Name"]',
    )!;
    nameSortBtn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }),
    );
    expect(onReorderColumns).toHaveBeenCalledWith(["status", "file.name", "done"]);

    // Arrow key navigation + Shift range selection.
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(handle.getFocusCell()).toEqual({ rowIndex: 0, colIndex: 0 });
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(handle.getFocusCell()).toEqual({ rowIndex: 1, colIndex: 1 });

    // Row-identity coordinate remap when rows reorder during refresh.
    const reordered = [rows[1]!, rows[0]!, ...rows.slice(2)];
    handle.update({
      rows: reordered,
      groups: [],
      columns: COLUMNS,
      gridTemplateColumns: "200px 120px 80px",
      onSortColumn,
      onReorderColumns,
      onRowClick,
      onRefresh,
      editor: {
        apply,
        mutate: async () => null,
        options: () => ({ editorKind: "text", values: [], freeText: true }),
      },
    });
    expect(handle.getFocusCell()).toEqual({ rowIndex: 0, colIndex: 1 });

    // Enter opens inline editor on editable cell and commits with Enter.
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(handle.getEditingCell()).toEqual({ rowIndex: 0, colIndex: 1 });
    await Promise.resolve();
    const cellInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Status"]',
    )!;
    expect(cellInput).not.toBeNull();
    cellInput.focus();
    cellInput.value = "in-progress";
    cellInput.dispatchEvent(new Event("input", { bubbles: true }));
    // Updating rows while editing preserves editor DOM and focus.
    handle.update({
      rows: reordered,
      groups: [],
      columns: COLUMNS,
      gridTemplateColumns: "200px 120px 80px",
      onSortColumn,
      onReorderColumns,
      onRowClick,
      onRefresh,
      editor: {
        apply,
        mutate: async () => null,
        options: () => ({ editorKind: "text", values: [], freeText: true }),
      },
    });
    expect(document.activeElement).toBe(cellInput);
    cellInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(apply).toHaveBeenCalledWith({
      propertyId: "status",
      rowKeys: ["notes/note-1.md"],
      edit: { kind: "set", value: { type: "text", value: "in-progress" } },
    });

    // Clean disposal.
    handle.destroy();
    expect(container.querySelector('[role="grid"]')).toBeNull();
  });

  it("supports header resize, pointer drag reorder, drop-to-group, and clipboard range actions", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const rows: BaseRow[] = [
      {
        path: "notes/a.md",
        cells: {
          "file.name": { type: "text", value: "A" },
          status: { type: "text", value: "todo" },
          done: { type: "checkbox", value: false },
        },
        group: "string:todo",
      },
      {
        path: "notes/b.md",
        cells: {
          "file.name": { type: "text", value: "B" },
          status: { type: "text", value: "done" },
          done: { type: "checkbox", value: true },
        },
        group: "string:done",
      },
    ];
    const onResizeColumn = vi.fn();
    const onPreviewColumnOrder = vi.fn();
    const onReorderColumns = vi.fn();
    const onDropToGroup = vi.fn();
    const mutate = vi.fn(async () => null);
    let clipboardText = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          clipboardText = text;
        },
        readText: async () => "shipped",
      },
    });

    const handle = mountBaseTableGrid(
      container,
      {
        rows,
        groups: [
          {
            id: "string:todo",
            label: "todo",
            count: 1,
            key: { type: "text", value: "todo" },
          },
          {
            id: "string:done",
            label: "done",
            count: 1,
            key: { type: "text", value: "done" },
          },
        ],
        columns: COLUMNS,
        gridTemplateColumns: "200px 120px 80px",
        onResizeColumn,
        onPreviewColumnOrder,
        onReorderColumns,
        onRowClick: vi.fn(),
        onRefresh: vi.fn(async () => {}),
        onDropToGroup,
        editor: {
          apply: vi.fn(async () => ({ applied: [], rejected: [] })),
          mutate,
          options: () => ({ editorKind: "text", values: [], freeText: true }),
        },
      },
      container,
    );

    const statusHeader = container.querySelector<HTMLElement>(
      '[data-reflow-key="status"]',
    )!;
    statusHeader.getBoundingClientRect = () =>
      ({ width: 200, height: 28, left: 200, top: 0, right: 400, bottom: 28, x: 200, y: 0, toJSON: () => ({}) }) as DOMRect;
    const nameHeader = container.querySelector<HTMLElement>(
      '[data-reflow-key="file.name"]',
    )!;
    nameHeader.getBoundingClientRect = () =>
      ({ width: 200, height: 28, left: 0, top: 0, right: 200, bottom: 28, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const doneHeader = container.querySelector<HTMLElement>(
      '[data-reflow-key="done"]',
    )!;
    doneHeader.getBoundingClientRect = () =>
      ({ width: 80, height: 28, left: 400, top: 0, right: 480, bottom: 28, x: 400, y: 0, toJSON: () => ({}) }) as DOMRect;

    const sash = container.querySelector<HTMLElement>(
      '[role="separator"][aria-label="Resize Status"]',
    )!;
    sash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(onResizeColumn).toHaveBeenCalledWith("status", 210, true);
    sash.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }),
    );
    expect(onResizeColumn).toHaveBeenCalledWith("status", 150, true);

    statusHeader.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 210, clientY: 10, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 20, clientY: 10 }));
    expect(document.body.querySelector('[data-column-drag-ghost="status"]')).not.toBeNull();
    expect(document.body.querySelector("[data-column-drop-indicator]")).not.toBeNull();
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 20, clientY: 10 }));
    expect(onReorderColumns).toHaveBeenCalledWith(["status", "file.name", "done"]);
    expect(document.body.querySelector('[data-column-drag-ghost="status"]')).toBeNull();
    expect(document.body.querySelector("[data-column-drop-indicator]")).toBeNull();

    const rowEl = container.querySelector<HTMLElement>('[data-table-row="notes/a.md"]')!;
    const header = container.querySelector<HTMLElement>('[data-base-group="string:done"]')!;
    header.getBoundingClientRect = () =>
      ({ width: 300, height: 30, left: 0, top: 0, right: 300, bottom: 30, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    rowEl.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 40, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 40, clientY: 10 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", {
      type: "text",
      value: "done",
    });

    const statusCell = container
      .querySelector<HTMLElement>('[data-table-row="notes/a.md"] [data-cell="status"]')!;
    const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
    statusCell.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    grid.dispatchEvent(
      new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true }),
    );
    await Promise.resolve();
    expect(clipboardText).toBe("todo");
    grid.dispatchEvent(
      new KeyboardEvent("keydown", { key: "v", ctrlKey: true, bubbles: true }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mutate).toHaveBeenCalled();
    grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mutate).toHaveBeenCalledTimes(2);

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

});
