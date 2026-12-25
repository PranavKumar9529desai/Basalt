import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import {
  mountKanbanBody,
  resolveGroupDrop,
  type NativeKanbanBodyInput,
} from "./native/kanbanBody";

const columns = [
  { id: "file.name", name: "File name", kind: "text", editable: false },
] as unknown as BaseResult["columns"];

const rows = [
  {
    path: "notes/a.md",
    row_id: "notes/a.md#2",
    group: "string:todo",
    cells: { "file.name": { type: "text", value: "Two" } },
  },
  {
    path: "notes/a.md",
    row_id: "notes/a.md#1",
    group: "string:done",
    cells: { "file.name": { type: "text", value: "One" } },
  },
] as unknown as BaseRow[];

const result = {
  groups: [
    { id: "string:todo", label: "todo", key: { type: "text", value: "todo" } },
    { id: "string:done", label: "done", key: { type: "text", value: "done" } },
  ],
} as unknown as BaseResult;

let cleanups: Array<() => void> = [];

function renderKanban(input: NativeKanbanBodyInput) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountKanbanBody(input);
  container.appendChild(handle.element);
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return { container, handle };
}

describe("KanbanBody drag-to-group", () => {
  beforeEach(() => {
    installViewServices({
      openNote: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    for (const dispose of cleanups) dispose();
    cleanups = [];
    cleanup();
  });

  it("drops a task card onto another column by row id, not parent path", () => {
    const onDropToGroup = vi.fn();
    renderKanban({
      result,
      visibleRows: rows,
      columns,
      onDropToGroup,
    });

    const store = new Map<string, string>();
    const dataTransfer = {
      setData: (kind: string, value: string) => {
        store.set(kind, value);
      },
      getData: (kind: string) => store.get(kind) ?? "",
      effectAllowed: "",
    };

    fireEvent.dragStart(screen.getByText("Two"), { dataTransfer });
    const target = document.querySelector('[data-kanban-column="string:done"]')!;
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md#2", { type: "text", value: "done" });
  });

  it("virtualizes a 200-row column to a bounded button window", () => {
    installViewServices({
      openNote: vi.fn(),
    } as unknown as ViewServices);
    const manyRows = Array.from({ length: 200 }, (_, index) => ({
      path: `notes/${index}.md`,
      row_id: `notes/${index}.md#${index}`,
      group: "string:todo",
      cells: { "file.name": { type: "text", value: `Note ${index}` } },
    })) as unknown as BaseRow[];

    renderKanban({
      result,
      visibleRows: manyRows,
      columns,
      onDropToGroup: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.length).toBeLessThan(40);
  });

  it("shows full sparse group counts and column heights beyond the first page", () => {
    installViewServices({
      openNote: vi.fn(),
    } as unknown as ViewServices);
    const sparseRows: Array<BaseRow | undefined> = Array.from({ length: 300 }, () => undefined);
    for (let index = 0; index < 120; index++) {
      sparseRows[index] = {
        path: `notes/todo-${index}.md`,
        row_id: `notes/todo-${index}.md#${index}`,
        group: "string:todo",
        cells: { "file.name": { type: "text", value: `Note ${index}` } },
      } as unknown as BaseRow;
    }
    for (let index = 200; index < 220; index++) {
      sparseRows[index] = {
        path: `notes/done-${index}.md`,
        row_id: `notes/done-${index}.md#${index}`,
        group: "string:done",
        cells: { "file.name": { type: "text", value: `Note ${index}` } },
      } as unknown as BaseRow;
    }
    const sparseResult = {
      groups: [
        { id: "string:todo", label: "todo", count: 200, key: { type: "text", value: "todo" } },
        { id: "string:done", label: "done", count: 100, key: { type: "text", value: "done" } },
      ],
      identity_property: "file.name",
    } as unknown as BaseResult;
    const onVisibleRangeChange = vi.fn();

    const { container } = renderKanban({
      result: sparseResult,
      visibleRows: [],
      sparseRows,
      totalCount: 300,
      columns,
      onVisibleRangeChange,
    });

    expect(container.textContent).toContain("todo (200)");
    expect(container.textContent).toContain("done (100)");
    const todoSpacer = container.querySelector(
      '[data-kanban-column="string:todo"] > div > div',
    ) as HTMLElement;
    expect(todoSpacer.style.height).toBe("9200px");
    expect(screen.getByText("Note 0")).toBeInTheDocument();
    expect(onVisibleRangeChange.mock.calls.some((call) => call[0] === 0)).toBe(true);
    expect(onVisibleRangeChange.mock.calls.some((call) => call[0] === 200)).toBe(true);
  });
});

describe("resolveGroupDrop", () => {
  it("writes the typed group value for a task row", () => {
    expect(resolveGroupDrop("status", "notes/a.md#3", { type: "text", value: "done" }, true)).toEqual({
      kind: "apply",
      propertyId: "status",
      rowId: "notes/a.md#3",
      edit: { kind: "set", value: { type: "text", value: "done" } },
    });
  });

  it("clears the property for the empty group", () => {
    expect(resolveGroupDrop("status", "notes/a.md", { type: "null" }, true)).toEqual({
      kind: "apply",
      propertyId: "status",
      rowId: "notes/a.md",
      edit: { kind: "clear" },
    });
  });

  it("moves a file row into the dropped folder group", () => {
    expect(resolveGroupDrop("file.folder", "notes/a.md", { type: "text", value: "archive" }, true)).toEqual({
      kind: "move-to-folder",
      path: "notes/a.md",
      folderValue: "archive",
    });
  });

  it("refuses folder moves for task rows with a notice", () => {
    expect(resolveGroupDrop("file.folder", "notes/a.md#3", { type: "text", value: "archive" }, true)).toEqual({
      kind: "notice",
      message:
        "Tasks cannot be moved into a folder from a group drop; move the containing note instead.",
    });
  });

  it("writes a typed number group value without a text re-wrap", () => {
    expect(
      resolveGroupDrop("rating", "notes/a.md", { type: "number", value: 42 }, true),
    ).toEqual({
      kind: "apply",
      propertyId: "rating",
      rowId: "notes/a.md",
      edit: { kind: "set", value: { type: "number", value: 42 } },
    });
  });

  it("writes a typed date group value without a text re-wrap", () => {
    expect(
      resolveGroupDrop("due", "notes/a.md", { type: "date", value: "2026-01-10" }, true),
    ).toEqual({
      kind: "apply",
      propertyId: "due",
      rowId: "notes/a.md",
      edit: { kind: "set", value: { type: "date", value: "2026-01-10" } },
    });
  });

  it("clears for a null group value passed by a column with no group", () => {
    expect(resolveGroupDrop("status", "notes/a.md", null, true)).toEqual({
      kind: "apply",
      propertyId: "status",
      rowId: "notes/a.md",
      edit: { kind: "clear" },
    });
  });

  it("does nothing for a read-only group property", () => {
    expect(
      resolveGroupDrop("line", "notes/a.md", { type: "number", value: 3 }, false),
    ).toBeNull();
  });

  it("does nothing without a group-by property", () => {
    expect(resolveGroupDrop(null, "notes/a.md", { type: "text", value: "done" }, true)).toBeNull();
  });
});
