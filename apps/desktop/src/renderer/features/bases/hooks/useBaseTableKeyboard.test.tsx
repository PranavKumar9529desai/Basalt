// @vitest-environment jsdom
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GroupedItem } from "../lib/groupedItems";
import { useBaseTableKeyboard, type CellCoord } from "./useBaseTableKeyboard";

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
