import { useCallback, useState } from "react";

/** The subset of a keyboard event this hook needs (React or native). */
export interface ListNavigationKeyEvent {
  key: string;
  preventDefault: () => void;
}

export interface ListKeyboardNavOptions<T> {
  items: readonly T[];
  /** Called for Enter on the highlighted item. Not called when the list is empty. */
  onSelect: (item: T, index: number) => void;
}

export interface ListKeyboardNav {
  selectedIndex: number;
  /** For pointer hover: keep highlight and cursor in agreement. */
  setSelectedIndex: (index: number) => void;
  /** Back to the first item — call when the query changes or the list reloads. */
  reset: () => void;
  onKeyDown: (event: ListNavigationKeyEvent) => void;
}

/**
 * Arrow/Enter navigation over a filtered list, with wraparound.
 *
 * Extracted because every picker in the app had the same forty lines of
 * `selectedIndex` state, modulo arithmetic and `preventDefault` bookkeeping
 * (`NotePickerModal` and `AssetPickerModal` were byte-identical apart from the
 * array name). It stays pure state: it never touches the DOM and never decides
 * focus — the caller owns the input.
 */
export function useListKeyboardNav<T>({
  items,
  onSelect,
}: ListKeyboardNavOptions<T>): ListKeyboardNav {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const reset = useCallback(() => setSelectedIndex(0), []);

  const onKeyDown = useCallback(
    (event: ListNavigationKeyEvent) => {
      if (items.length === 0) {
        if (event.key === "Enter" || event.key === "ArrowDown") {
          event.preventDefault();
        }
        return;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % items.length);
        return;
      }

      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        const item = items[selectedIndex];
        if (item !== undefined) onSelect(item, selectedIndex);
      }
    },
    [items, onSelect, selectedIndex],
  );

  return { selectedIndex, setSelectedIndex, reset, onKeyDown };
}
