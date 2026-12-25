// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { signal } from "@workspace/utils/pure";
import type { PropertyEditorActions } from "../lib/propertyEditorController";
import type { BaseResult, BaseRow } from "../types";
import { handleTableGridKeyDown } from "../components/native/tableGridKeyboard";

const COLUMNS: BaseResult["columns"] = [
  { id: "status", name: "Status", kind: "text", editable: true },
  { id: "done", name: "Done", kind: "bool", editable: true },
];

const ROW_A: BaseRow = {
  path: "notes/task.md",
  row_id: "notes/task.md#1",
  cells: {
    status: { type: "text", value: "todo" },
    done: { type: "checkbox", value: false },
  },
  group: null,
  is_folder: false,
} as BaseRow;

const SPARSE_ROW_C: BaseRow = {
  path: "notes/c.md",
  cells: { status: { type: "text", value: "doing" } },
  group: null,
  is_folder: false,
} as BaseRow;

function keyEvent(
  key: string,
  target: HTMLElement | object | null = null,
): KeyboardEvent {
  return {
    key,
    target,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent;
}

function setup(options: {
  flatTotal?: number;
  rowAtFlat?: (index: number) => BaseRow | undefined;
  focusCell?: { rowIndex: number; colIndex: number } | null;
  anchorCell?: { rowIndex: number; colIndex: number } | null;
  editingCell?: { rowIndex: number; colIndex: number } | null;
  columns?: BaseResult["columns"];
} = {}) {
  const anchorCell = signal(options.anchorCell ?? null);
  const focusCell = signal(options.focusCell ?? null);
  const editingCell = signal(options.editingCell ?? null);
  const onRowClick = vi.fn();
  const onEnsureRange = vi.fn();
  const scrollToFlatIndex = vi.fn();
  const renderRows = vi.fn();
  const apply = vi.fn(async () => ({ applied: [], rejected: [] }));
  const editor: Pick<PropertyEditorActions, "apply" | "mutate" | "options"> = {
    apply,
    mutate: vi.fn(async () => null),
    options: () => ({ editorKind: "text", values: [], freeText: true }),
  };
  const rowAtFlat = options.rowAtFlat ?? ((index: number) => (index === 0 ? ROW_A : undefined));
  const args = {
    anchorCell,
    focusCell,
    editingCell,
    flatTotal: options.flatTotal ?? 1,
    cols: options.columns ?? COLUMNS,
    rowAtFlat,
    canEditCoord: (coord: { rowIndex: number; colIndex: number }) => {
      const row = rowAtFlat(coord.rowIndex);
      const col = (options.columns ?? COLUMNS)[coord.colIndex];
      return Boolean(row && col?.editable);
    },
    scrollToFlatIndex,
    renderRows,
    editor,
    onRowClick,
    onEnsureRange,
  };
  const { result } = renderHook(() => (event: KeyboardEvent) =>
    handleTableGridKeyDown({ ...args, event }),
  );
  return {
    handler: result.current,
    anchorCell,
    focusCell,
    editingCell,
    onRowClick,
    onEnsureRange,
    scrollToFlatIndex,
    apply,
  };
}

describe("native table keyboard Space activation", () => {
  it("cycles a focused task-status cell on Space", () => {
    const env = setup({ focusCell: { rowIndex: 0, colIndex: 0 } });
    const event = keyEvent(" ");
    env.handler(event);
    expect(env.apply).toHaveBeenCalledWith({
      propertyId: "status",
      rowKeys: ["notes/task.md#1"],
      edit: { kind: "set", value: { type: "text", value: "in_progress" } },
    });
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("toggles a focused checkbox cell on Space", () => {
    const env = setup({ focusCell: { rowIndex: 0, colIndex: 1 } });
    env.handler(keyEvent(" "));
    expect(env.apply).toHaveBeenCalledWith({
      propertyId: "done",
      rowKeys: ["notes/task.md#1"],
      edit: { kind: "set", value: { type: "checkbox", value: true } },
    });
  });

  it("never fires Space activation while a cell editor is open", () => {
    const env = setup({
      focusCell: { rowIndex: 0, colIndex: 0 },
      editingCell: { rowIndex: 0, colIndex: 0 },
    });
    env.handler(keyEvent(" "));
    expect(env.apply).not.toHaveBeenCalled();
  });

  it("never fires Space activation from an input target", () => {
    const env = setup({ focusCell: { rowIndex: 0, colIndex: 0 } });
    env.handler(keyEvent(" ", document.createElement("input")));
    expect(env.apply).not.toHaveBeenCalled();
  });
});

describe("native table keyboard sparse frontier", () => {
  const sparseSetup = (focusRowIndex: number) =>
    setup({
      flatTotal: 361,
      rowAtFlat: (index) =>
        index === 0 ? ROW_A : index === 240 ? SPARSE_ROW_C : undefined,
      focusCell: { rowIndex: focusRowIndex, colIndex: 0 },
      anchorCell: { rowIndex: focusRowIndex, colIndex: 0 },
    });

  it("steps one flat row past loaded slots and requests the landing page", () => {
    const at0 = sparseSetup(0);
    at0.handler(keyEvent("ArrowDown"));
    expect(at0.focusCell.get()).toEqual({ rowIndex: 1, colIndex: 0 });
    expect(at0.anchorCell.get()).toEqual({ rowIndex: 1, colIndex: 0 });
    expect(at0.onEnsureRange).toHaveBeenCalledWith(1);
    expect(at0.scrollToFlatIndex).toHaveBeenCalledWith(1);
  });

  it("crosses from the last loaded row into the unloaded frontier", () => {
    const at119 = sparseSetup(119);
    at119.handler(keyEvent("ArrowDown"));
    expect(at119.focusCell.get()).toEqual({ rowIndex: 120, colIndex: 0 });
    expect(at119.onEnsureRange).toHaveBeenCalledWith(120);
  });

  it("steps up one flat row into an unloaded slot instead of skipping to the previous loaded row", () => {
    const at240 = sparseSetup(240);
    at240.handler(keyEvent("ArrowUp"));
    expect(at240.focusCell.get()).toEqual({ rowIndex: 239, colIndex: 0 });
    expect(at240.onEnsureRange).toHaveBeenCalledWith(239);
    expect(at240.scrollToFlatIndex).toHaveBeenCalledWith(239);
  });

  it("does not request a page when the landing row is loaded", () => {
    const at240 = sparseSetup(240);
    at240.handler(keyEvent("ArrowRight"));
    expect(at240.onEnsureRange).not.toHaveBeenCalled();
    expect(at240.focusCell.get()).toEqual({ rowIndex: 240, colIndex: 1 });
  });

  it("opens the sparse row on Enter, not a dense row at that index", () => {
    const at240 = sparseSetup(240);
    at240.handler(keyEvent("Enter"));
    expect(at240.onRowClick).toHaveBeenCalledWith(
      expect.objectContaining({ path: "notes/c.md" }),
    );
  });

  it("requests the page instead of opening or editing an unloaded row", () => {
    const at120 = sparseSetup(120);
    at120.handler(keyEvent("Enter"));
    expect(at120.onEnsureRange).toHaveBeenCalledWith(120);
    expect(at120.onRowClick).not.toHaveBeenCalled();

    at120.handler(keyEvent("F2"));
    expect(at120.editingCell.get()).toBeNull();
  });

  it("clamps at the last flat row", () => {
    const atLast = sparseSetup(360);
    atLast.handler(keyEvent("ArrowDown"));
    expect(atLast.focusCell.get()).toEqual({ rowIndex: 360, colIndex: 0 });
  });
});
