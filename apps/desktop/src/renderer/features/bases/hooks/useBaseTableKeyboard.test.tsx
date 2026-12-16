// @vitest-environment jsdom
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BaseRow } from "../types";
import { useBaseTableKeyboard, type CellCoord } from "./useBaseTableKeyboard";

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

function keyEvent(
  key: string,
  target: HTMLElement = document.body,
): ReactKeyboardEvent<HTMLElement> {
  return {
    key,
    target,
    preventDefault: vi.fn(),
  } as unknown as ReactKeyboardEvent<HTMLElement>;
}

function setup(
  overrides: {
    editingCell?: CellCoord | null;
    focusCell?: CellCoord | null;
  } = {},
) {
  const onCycleStatusCell = vi.fn();
  const onToggleCheckboxCell = vi.fn();
  const { result } = renderHook(() =>
    useBaseTableKeyboard({
      rowCount: 1,
      getRowAt: (index) => (index === 0 ? ROW_A : undefined),
      columnCount: 2,
      anchorCell: overrides.focusCell ?? null,
      focusCell: overrides.focusCell ?? { rowIndex: 0, colIndex: 0 },
      editingCell: overrides.editingCell ?? null,
      onSelectCell: vi.fn(),
      onToggleCheckboxCell,
      onCycleStatusCell,
      onOpenRow: vi.fn(),
      scrollToIndex: vi.fn(),
    }),
  );
  return { handler: result.current, onCycleStatusCell, onToggleCheckboxCell };
}

describe("useBaseTableKeyboard Space activation", () => {
  it("offers the focused cell to the status-cycle and checkbox callbacks on Space", () => {
    const { handler, onCycleStatusCell, onToggleCheckboxCell } = setup();
    const event = keyEvent(" ");
    handler(event);
    expect(onCycleStatusCell).toHaveBeenCalledWith({
      rowIndex: 0,
      colIndex: 0,
    });
    expect(onToggleCheckboxCell).toHaveBeenCalledWith({
      rowIndex: 0,
      colIndex: 0,
    });
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("never fires Space activation while a cell editor is open", () => {
    const { handler, onCycleStatusCell, onToggleCheckboxCell } = setup({
      editingCell: { rowIndex: 0, colIndex: 0 },
    });
    handler(keyEvent(" "));
    expect(onCycleStatusCell).not.toHaveBeenCalled();
    expect(onToggleCheckboxCell).not.toHaveBeenCalled();
  });

  it("never fires Space activation from an input target", () => {
    const { handler, onCycleStatusCell, onToggleCheckboxCell } = setup();
    handler(keyEvent(" ", document.createElement("input")));
    expect(onCycleStatusCell).not.toHaveBeenCalled();
    expect(onToggleCheckboxCell).not.toHaveBeenCalled();
  });
});

// Flat space has a logical row at every index below the total; loaded
// slots are sparse (row 0 and row 240 here, holes between them).
const SPARSE_ROW_C: BaseRow = {
  path: "notes/c.md",
  cells: { status: { type: "text", value: "doing" } },
  group: null,
  is_folder: false,
} as BaseRow;

function sparseSetup(focusRowIndex: number) {
  const onSelectCell = vi.fn();
  const onOpenRow = vi.fn();
  const onStartEditCell = vi.fn();
  const onEnsureRange = vi.fn();
  const scrollToIndex = vi.fn();
  const { result } = renderHook(() =>
    useBaseTableKeyboard({
      rowCount: 361,
      getRowAt: (index) =>
        index === 0 ? ROW_A : index === 240 ? SPARSE_ROW_C : undefined,
      columnCount: 2,
      anchorCell: { rowIndex: focusRowIndex, colIndex: 0 },
      focusCell: { rowIndex: focusRowIndex, colIndex: 0 },
      editingCell: null,
      onSelectCell,
      onStartEditCell,
      onOpenRow,
      scrollToIndex,
      onEnsureRange,
    }),
  );
  return {
    handler: result.current,
    onSelectCell,
    onOpenRow,
    onStartEditCell,
    onEnsureRange,
    scrollToIndex,
  };
}

describe("useBaseTableKeyboard sparse frontier", () => {
  it("steps one flat row past loaded slots and requests the landing page", () => {
    const at0 = sparseSetup(0);
    at0.handler(keyEvent("ArrowDown"));
    expect(at0.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 1, colIndex: 0 },
      { rowIndex: 1, colIndex: 0 },
    );
    expect(at0.onEnsureRange).toHaveBeenCalledWith(1, 1);
    expect(at0.scrollToIndex).toHaveBeenCalledWith(1);
  });

  it("crosses from the last loaded row into the unloaded frontier", () => {
    const at119 = sparseSetup(119);
    at119.handler(keyEvent("ArrowDown"));
    expect(at119.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 120, colIndex: 0 },
      { rowIndex: 120, colIndex: 0 },
    );
    expect(at119.onEnsureRange).toHaveBeenCalledWith(120, 120);
  });

  it("steps up one flat row into an unloaded slot instead of skipping to the previous loaded row", () => {
    const at240 = sparseSetup(240);
    at240.handler(keyEvent("ArrowUp"));
    expect(at240.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 239, colIndex: 0 },
      { rowIndex: 239, colIndex: 0 },
    );
    expect(at240.onEnsureRange).toHaveBeenCalledWith(239, 239);
    expect(at240.scrollToIndex).toHaveBeenCalledWith(239);
  });

  it("does not request a page when the landing row is loaded", () => {
    const at240 = sparseSetup(240);
    at240.handler(keyEvent("ArrowRight"));
    expect(at240.onEnsureRange).not.toHaveBeenCalled();
    expect(at240.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 240, colIndex: 1 },
      { rowIndex: 240, colIndex: 1 },
    );
  });

  it("opens the sparse row on Enter, not a dense row at that index", () => {
    const { handler, onOpenRow } = sparseSetup(240);
    handler(keyEvent("Enter"));
    expect(onOpenRow).toHaveBeenCalledWith(
      expect.objectContaining({ path: "notes/c.md" }),
    );
  });

  it("requests the page instead of opening or editing an unloaded row", () => {
    const { handler, onOpenRow, onStartEditCell, onEnsureRange } =
      sparseSetup(120);
    handler(keyEvent("Enter"));
    expect(onEnsureRange).toHaveBeenCalledWith(120, 120);
    expect(onOpenRow).not.toHaveBeenCalled();

    handler(keyEvent("F2"));
    expect(onStartEditCell).not.toHaveBeenCalled();
  });

  it("clamps at the last flat row", () => {
    const atLast = sparseSetup(360);
    atLast.handler(keyEvent("ArrowDown"));
    expect(atLast.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 360, colIndex: 0 },
      { rowIndex: 360, colIndex: 0 },
    );
  });
});
