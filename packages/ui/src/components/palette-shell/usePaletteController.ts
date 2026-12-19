import {
  useListKeyboardNav,
  type ListNavigationKeyEvent,
} from "@workspace/utils";
import {
  useCallback,
  useDeferredValue,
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
  /** Defaults to onClose; consumed by the shared navigation hook. */
  onEscape?: () => void;
  /** Surface-controlled Tab behavior; the shell consumes the key in every case. */
  onTab?: (event: ListNavigationKeyEvent) => void;
  /** Wraps selection at both ends when true (default). */
  wrap?: boolean;
  /** Visible rows moved by PageUp/PageDown. */
  pageSize?: number;
  /** Trailing selectable rows rendered by the caller outside the item list. */
  extraCount?: number;
  onSelectExtra?: (index: number) => void;
}

export interface PaletteScrollRequest {
  index: number;
  token: number;
}

export interface PaletteController<T> {
  query: string;
  /** Sets the query and resets the selection to the first row. */
  setQuery: (value: string) => void;
  /** Items derived from the deferred query while open; empty while closed. */
  items: readonly T[];
  /** Effective selection index, clamped to the selectable rows. */
  selectedIndex: number;
  /** Keyboard-driven nearest-scroll request for the virtual list. */
  scrollRequest: PaletteScrollRequest | null;
  /** Pointer hover: select without scrolling. */
  onHover: (index: number) => void;
  selectNext: () => void;
  selectPrev: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onSelectItem: (item: T) => void;
}

const EXTRA_ROW = Symbol("palette-controller-extra-row");
const EMPTY_ITEMS: readonly never[] = [];

/**
 * Shared synchronous palette state: deferred query plus the common prompt
 * interaction seam. Extra trailing rows ride along as sentinel entries so
 * selection, keyboard navigation, and clamping cover them uniformly.
 */
export function usePaletteController<T>({
  open,
  getItems,
  onSelect,
  onClose,
  onEscape,
  onTab,
  wrap = true,
  pageSize = 10,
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

  const navItems = useMemo<readonly (T | typeof EXTRA_ROW)[]>(() => {
    if (extraTotal === 0) return items;
    return [
      ...items,
      ...Array.from({ length: extraTotal }, (): typeof EXTRA_ROW => EXTRA_ROW),
    ];
  }, [items, extraTotal]);

  const handleNavSelect = useCallback(
    (entry: T | typeof EXTRA_ROW, index: number, _event: ListNavigationKeyEvent) => {
      if (entry === EXTRA_ROW) {
        onSelectExtra?.(index - items.length);
        return;
      }
      onSelect(entry);
    },
    [items.length, onSelect, onSelectExtra],
  );

  const nav = useListKeyboardNav({
    items: navItems,
    onSelect: handleNavSelect,
    wrap,
    pageSize,
    onEscape: onEscape ?? onClose,
    onTab,
  });
  const { reset: resetNavSelection } = nav;

  // Opening starts from a blank query at the first row.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setQueryState("");
      resetNavSelection();
    }
  }

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      resetNavSelection();
    },
    [resetNavSelection],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => nav.onKeyDown(event),
    [nav],
  );

  const onSelectItem = useCallback(
    (item: T) => onSelect(item),
    [onSelect],
  );

  return {
    query,
    setQuery,
    items,
    selectedIndex: nav.selectedIndex,
    scrollRequest: nav.scrollRequest,
    onHover: nav.hover,
    selectNext: nav.selectNext,
    selectPrev: nav.selectPrev,
    onKeyDown,
    onSelectItem,
  };
}
