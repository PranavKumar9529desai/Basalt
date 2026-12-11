import { useListKeyboardNav } from "@workspace/utils";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";

export interface PaletteControllerOptions<T> {
  open: boolean;
  /** Pure sync item source; the caller memoizes it. */
  getItems: (query: string) => readonly T[];
  /** The caller owns confirm semantics. */
  onSelect: (item: T) => void;
  onClose: () => void;
  /** Defaults to onClose; handled here, not by the list-navigation hook. */
  onEscape?: () => void;
  /** Wraps selection at both ends when true (default). */
  wrap?: boolean;
  /** Trailing selectable rows rendered by the caller outside the item list. */
  extraCount?: number;
  onSelectExtra?: (index: number) => void;
}

export interface PaletteController<T> {
  query: string;
  /** Sets the query and resets the selection to the first row. */
  setQuery: (value: string) => void;
  /** Items derived from the deferred query while open; empty while closed. */
  items: readonly T[];
  /** Effective selection index, clamped to the selectable rows. */
  selectedIndex: number;
  selectNext: () => void;
  selectPrev: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onSelectItem: (item: T) => void;
}

const EXTRA_ROW = Symbol("palette-controller-extra-row");
const EMPTY_ITEMS: readonly never[] = [];

/**
 * Shared synchronous palette state: deferred query, selection, and keyboard
 * handling, with no DOM or scroll code. Selection math delegates to
 * useListKeyboardNav when wrapping; extra rows ride along as sentinel
 * entries so the index space covers items plus trailing rows.
 */
export function usePaletteController<T>({
  open,
  getItems,
  onSelect,
  onClose,
  onEscape,
  wrap = true,
  extraCount = 0,
  onSelectExtra,
}: PaletteControllerOptions<T>): PaletteController<T> {
  const [query, setQueryState] = useState("");
  const deferredQuery = useDeferredValue(query);

  const items = useMemo<readonly T[]>(
    () => (open ? getItems(deferredQuery) : EMPTY_ITEMS),
    [open, getItems, deferredQuery],
  );
  const extraTotal = open ? Math.max(0, extraCount) : 0;
  const total = items.length + extraTotal;

  const navItems = useMemo<readonly (T | typeof EXTRA_ROW)[]>(() => {
    if (extraTotal === 0) return items;
    return [
      ...items,
      ...Array.from({ length: extraTotal }, (): typeof EXTRA_ROW => EXTRA_ROW),
    ];
  }, [items, extraTotal]);

  const handleNavSelect = useCallback(
    (entry: T | typeof EXTRA_ROW, index: number) => {
      if (entry === EXTRA_ROW) {
        onSelectExtra?.(index - items.length);
        return;
      }
      onSelect(entry);
    },
    [items.length, onSelect, onSelectExtra],
  );

  const nav = useListKeyboardNav({ items: navItems, onSelect: handleNavSelect });
  const setNavSelectedIndex = nav.setSelectedIndex;
  const resetNavSelection = nav.reset;
  const navOnKeyDown = nav.onKeyDown;

  // Opening starts from a blank query at the first row.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setQueryState("");
      setNavSelectedIndex(0);
    }
  }

  // Keep the underlying index inside a shrunken list; the exposed index is
  // clamped below regardless, so a render shows only in-range rows.
  useEffect(() => {
    if (total === 0) {
      if (nav.selectedIndex !== 0) setNavSelectedIndex(0);
    } else if (nav.selectedIndex > total - 1) {
      setNavSelectedIndex(total - 1);
    }
  }, [nav.selectedIndex, total, setNavSelectedIndex]);

  const selectedIndex =
    total === 0 ? 0 : Math.min(Math.max(nav.selectedIndex, 0), total - 1);

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      resetNavSelection();
    },
    [resetNavSelection],
  );

  const selectNext = useCallback(() => {
    if (total === 0) return;
    if (wrap) {
      navOnKeyDown({ key: "ArrowDown", preventDefault: () => {} });
      return;
    }
    setNavSelectedIndex(Math.min(selectedIndex + 1, total - 1));
  }, [total, wrap, navOnKeyDown, setNavSelectedIndex, selectedIndex]);

  const selectPrev = useCallback(() => {
    if (total === 0) return;
    if (wrap) {
      navOnKeyDown({ key: "ArrowUp", preventDefault: () => {} });
      return;
    }
    setNavSelectedIndex(Math.max(selectedIndex - 1, 0));
  }, [total, wrap, navOnKeyDown, setNavSelectedIndex, selectedIndex]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        (onEscape ?? onClose)();
        return;
      }
      if (total === 0) {
        if (event.key === "Enter" || event.key === "ArrowDown") {
          event.preventDefault();
        }
        return;
      }
      if (!wrap && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        setNavSelectedIndex(
          event.key === "ArrowDown"
            ? Math.min(selectedIndex + 1, total - 1)
            : Math.max(selectedIndex - 1, 0),
        );
        return;
      }
      navOnKeyDown(event);
    },
    [
      onEscape,
      onClose,
      total,
      wrap,
      selectedIndex,
      setNavSelectedIndex,
      navOnKeyDown,
    ],
  );

  const onSelectItem = useCallback(
    (item: T) => onSelect(item),
    [onSelect],
  );

  return {
    query,
    setQuery,
    items,
    selectedIndex,
    selectNext,
    selectPrev,
    onKeyDown,
    onSelectItem,
  };
}