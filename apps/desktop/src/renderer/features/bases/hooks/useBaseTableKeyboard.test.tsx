// @vitest-environment jsdom
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GroupedItem } from "../lib/groupedItems";
import {
  adjacentRowIndexFrom,
  useBaseTableKeyboard,
  type CellCoord,
} from "./useBaseTableKeyboard";

const ITEMS: GroupedItem[] = [
  {
    kind: "row",
    key: "row-0",
    row: {
      path: "notes/task.md",
      row_id: "notes/task.md#1",
      cells: {
        status: { type: "text", value: "todo" },
        done: { type: "checkbox", value: false },
      },
      group: null,
      is_folder: false,
    },
  },
];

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

function setup(overrides: {
  editingCell?: CellCoord | null;
  focusCell?: CellCoord | null;
} = {}) {
  const onCycleStatusCell = vi.fn();
  const onToggleCheckboxCell = vi.fn();
  const { result } = renderHook(() =>
    useBaseTableKeyboard({
      items: ITEMS,
      columnCount: 2,
      anchorCell: overrides.focusCell ?? null,
      focusCell: overrides.focusCell ?? { rowIndex: 0, colIndex: 0 },
      editingCell: overrides.editingCell ?? null,
      onSelectCell: vi.fn(),
      onCycleStatusCell,
      onToggleCheckboxCell,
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
    expect(onCycleStatusCell).toHaveBeenCalledWith({ rowIndex: 0, colIndex: 0 });
    expect(onToggleCheckboxCell).toHaveBeenCalledWith({ rowIndex: 0, colIndex: 0 });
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

// Dense rows are compacted ([a, c]); sparse indices are virtual (a=0, c=240).
const SPARSE_ROW_C: GroupedItem = {
  kind: "row",
  key: "row-c",
  row: {
    path: "notes/c.md",
    cells: { status: { type: "text", value: "doing" } },
    group: null,
    is_folder: false,
  },
};

function sparseSetup(focusRowIndex: number) {
  const onSelectCell = vi.fn();
  const onOpenRow = vi.fn();
  const scrollToIndex = vi.fn();
  const { result } = renderHook(() =>
    useBaseTableKeyboard({
      items: ITEMS,
      getItemAt: (index) =>
        index === 0 ? ITEMS[0] : index === 240 ? SPARSE_ROW_C : undefined,
      itemCount: 361,
      columnCount: 2,
      anchorCell: { rowIndex: focusRowIndex, colIndex: 0 },
      focusCell: { rowIndex: focusRowIndex, colIndex: 0 },
      editingCell: null,
      onSelectCell,
      onOpenRow,
      scrollToIndex,
    }),
  );
  return { handler: result.current, onSelectCell, onOpenRow, scrollToIndex };
}

describe("useBaseTableKeyboard sparse mode", () => {
  it("skips unloaded sparse slots on ArrowDown/ArrowUp", () => {
    const at0 = sparseSetup(0);
    at0.handler(keyEvent("ArrowDown"));
    expect(at0.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 240, colIndex: 0 },
      { rowIndex: 240, colIndex: 0 },
    );
    expect(at0.scrollToIndex).toHaveBeenCalledWith(240);

    const at240 = sparseSetup(240);
    at240.handler(keyEvent("ArrowUp"));
    expect(at240.onSelectCell).toHaveBeenCalledWith(
      { rowIndex: 0, colIndex: 0 },
      { rowIndex: 0, colIndex: 0 },
    );
  });

  it("opens the sparse row on Enter, not the dense row at that index", () => {
    const { handler, onOpenRow } = sparseSetup(240);
    handler(keyEvent("Enter"));
    expect(onOpenRow).toHaveBeenCalledWith(
      expect.objectContaining({ path: "notes/c.md" }),
    );
  });

  it("adjacentRowIndexFrom skips holes and headers in sparse space", () => {
    const at = (index: number) =>
      index === 240 ? SPARSE_ROW_C : undefined;
    expect(adjacentRowIndexFrom(at, 361, 0, 1)).toBe(240);
    expect(adjacentRowIndexFrom(at, 361, 240, 1)).toBe(240);
    expect(adjacentRowIndexFrom(at, 361, 240, -1)).toBe(240);
  });
});
