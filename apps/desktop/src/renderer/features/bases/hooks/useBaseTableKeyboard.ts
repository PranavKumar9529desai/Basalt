import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { GroupedItem } from "../lib/groupedItems";
import type { BaseRow } from "../types";

interface BaseTableKeyboardOptions {
  items: GroupedItem[];
  selectedIndex: number | null;
  onSelectIndex: (index: number | null) => void;
  onOpenRow: (row: BaseRow) => void;
  scrollToIndex: (index: number) => void;
}

export function useBaseTableKeyboard({
  items,
  selectedIndex,
  onSelectIndex,
  onOpenRow,
  scrollToIndex,
}: BaseTableKeyboardOptions): (event: ReactKeyboardEvent<HTMLElement>) => void {
  return (event) => {
    const focused = event.target instanceof HTMLElement ? event.target : null;
    if (focused?.isContentEditable || focused?.matches("input, textarea, select")) return;
    const indexes = items
      .map((item, index) => (item.kind === "row" ? index : -1))
      .filter((index) => index >= 0);
    if (indexes.length === 0) return;
    const current = selectedIndex === null ? -1 : indexes.indexOf(selectedIndex);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.min(
        Math.max(current + (event.key === "ArrowDown" ? 1 : -1), 0),
        indexes.length - 1,
      );
      onSelectIndex(indexes[next]!);
      scrollToIndex(indexes[next]!);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[selectedIndex ?? indexes[0]!];
      if (item?.kind === "row") onOpenRow(item.row);
    } else if (event.key === "Escape") {
      onSelectIndex(null);
    }
  };
}
