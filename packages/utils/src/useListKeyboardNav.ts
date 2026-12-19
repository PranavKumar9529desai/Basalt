import { useCallback, useEffect, useRef, useState } from "react";

/** The subset of a keyboard event this hook needs (React or native). */
export interface ListNavigationKeyEvent {
  key: string;
  preventDefault: () => void;
  isComposing?: boolean;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  nativeEvent?: {
    isComposing?: boolean;
    keyCode?: number;
  };
}

export type ListSelectionSource = "keyboard" | "pointer" | "programmatic";

export interface ListScrollRequest {
  index: number;
  /** Monotonic token so repeating a request for the same row still scrolls. */
  token: number;
}

export interface ListKeyboardNavOptions<T> {
  items: readonly T[];
  /** Called for Enter on the highlighted item. Not called when the list is empty. */
  onSelect: (item: T, index: number, event: ListNavigationKeyEvent) => void;
  /** Wraps ArrowUp/ArrowDown at both ends (default true). */
  wrap?: boolean;
  /** Rows moved by PageUp/PageDown (default 10). */
  pageSize?: number;
  /** Escape is consumed and routed here. */
  onEscape?: () => void;
  /** Tab is consumed by the prompt shell and delegated to the surface. */
  onTab?: (event: ListNavigationKeyEvent) => void;
  /** Optional controlled index; omit to let the hook own selection state. */
  selectedIndex?: number;
  onSelectedIndexChange?: (index: number, source: ListSelectionSource) => void;
}

export interface ListKeyboardNav {
  selectedIndex: number;
  /** Latest keyboard-driven scroll request; pointer hover leaves it untouched. */
  scrollRequest: ListScrollRequest | null;
  /** Move selection. Only keyboard moves request scrolling. */
  setSelectedIndex: (index: number, source?: ListSelectionSource) => void;
  /** Pointer hover: highlight a row without requesting a scroll. */
  hover: (index: number) => void;
  /** Reset to the first row and clear any pending scroll request. */
  reset: () => void;
  requestScroll: (index?: number) => void;
  onKeyDown: (event: ListNavigationKeyEvent) => void;
  selectNext: () => void;
  selectPrev: () => void;
}

function composing(event: ListNavigationKeyEvent): boolean {
  return (
    event.isComposing === true ||
    event.keyCode === 229 ||
    event.nativeEvent?.isComposing === true ||
    event.nativeEvent?.keyCode === 229
  );
}

function clampIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(Math.max(index, 0), total - 1);
}

/**
 * Shared prompt navigation over any row list: wrapping arrows, Home/End,
 * PageUp/PageDown, Ctrl+P/Ctrl+N, Enter, Escape, surface-delegated Tab,
 * IME composition guards, hover-without-scroll and keyboard scroll requests.
 * It leaves DOM and focus ownership to the caller.
 */
export function useListKeyboardNav<T>({
  items,
  onSelect,
  wrap = true,
  pageSize = 10,
  onEscape,
  onTab,
  selectedIndex: controlledIndex,
  onSelectedIndexChange,
}: ListKeyboardNavOptions<T>): ListKeyboardNav {
  const controlled = controlledIndex !== undefined;
  const [internalIndex, setInternalIndex] = useState(0);
  const total = items.length;
  const selectedIndex = clampIndex(
    controlled ? (controlledIndex as number) : internalIndex,
    total,
  );
  const [scrollRequest, setScrollRequest] = useState<ListScrollRequest | null>(
    null,
  );
  const tokenRef = useRef(0);
  const controlledRef = useRef(controlled);
  controlledRef.current = controlled;
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;
  const onSelectedIndexChangeRef = useRef(onSelectedIndexChange);
  onSelectedIndexChangeRef.current = onSelectedIndexChange;

  // A shrinking list keeps selection on its new last row rather than restoring
  // a stale out-of-range index if the list later grows again.
  useEffect(() => {
    if (!controlled && internalIndex !== selectedIndex) {
      setInternalIndex(selectedIndex);
    }
  }, [controlled, internalIndex, selectedIndex]);

  const commit = useCallback(
    (index: number, source: ListSelectionSource) => {
      if (total === 0) return;
      const next = clampIndex(index, total);
      if (controlled) {
        if (next !== selectedIndex) onSelectedIndexChange?.(next, source);
      } else if (next !== selectedIndex) {
        setInternalIndex(next);
      }
      if (source === "keyboard") {
        tokenRef.current += 1;
        setScrollRequest({ index: next, token: tokenRef.current });
      }
    },
    [
      controlled,
      onSelectedIndexChange,
      selectedIndex,
      total,
    ],
  );

  const setSelectedIndex = useCallback(
    (index: number, source: ListSelectionSource = "programmatic") => {
      commit(index, source);
    },
    [commit],
  );

  const hover = useCallback(
    (index: number) => {
      if (total === 0) return;
      commit(index, "pointer");
    },
    [commit, total],
  );

  const reset = useCallback(() => {
    if (controlledRef.current) {
      if (selectedIndexRef.current !== 0) {
        onSelectedIndexChangeRef.current?.(0, "programmatic");
      }
    } else {
      setInternalIndex(0);
    }
    setScrollRequest(null);
  }, []);

  const requestScroll = useCallback(
    (index: number = selectedIndex) => {
      if (total === 0) return;
      tokenRef.current += 1;
      setScrollRequest({
        index: clampIndex(index, total),
        token: tokenRef.current,
      });
    },
    [selectedIndex, total],
  );

  const step = useCallback(
    (delta: number, allowWrap: boolean) => {
      if (total === 0) return 0;
      const next = selectedIndex + delta;
      if (allowWrap) return ((next % total) + total) % total;
      return clampIndex(next, total);
    },
    [selectedIndex, total],
  );

  const selectNext = useCallback(() => {
    if (total === 0) return;
    commit(step(1, wrap), "keyboard");
  }, [commit, step, total, wrap]);

  const selectPrev = useCallback(() => {
    if (total === 0) return;
    commit(step(-1, wrap), "keyboard");
  }, [commit, step, total, wrap]);

  const onKeyDown = useCallback(
    (event: ListNavigationKeyEvent) => {
      const key = event.key;
      const isComposing = composing(event);

      if (key === "Escape") {
        if (isComposing) return;
        event.preventDefault();
        onEscape?.();
        return;
      }

      if (key === "Tab") {
        // Prompt shell consumes Tab; during composition the IME owns it.
        if (isComposing) return;
        event.preventDefault();
        onTab?.(event);
        return;
      }

      if (key === "Enter") {
        if (isComposing) return;
        event.preventDefault();
        if (total === 0) return;
        const item = items[selectedIndex];
        if (item !== undefined) onSelect(item, selectedIndex, event);
        return;
      }

      if (
        key === "ArrowDown" ||
        key === "ArrowUp" ||
        key === "PageDown" ||
        key === "PageUp"
      ) {
        if (isComposing) return;
        event.preventDefault();
        if (total === 0) return;
        if (key === "ArrowDown") {
          commit(step(1, wrap), "keyboard");
        } else if (key === "ArrowUp") {
          commit(step(-1, wrap), "keyboard");
        } else if (key === "PageDown") {
          commit(step(Math.max(1, pageSize), false), "keyboard");
        } else {
          commit(step(-Math.max(1, pageSize), false), "keyboard");
        }
        return;
      }

      if (key === "Home" || key === "End") {
        // Obsidian leaves Home/End unguarded by composition.
        event.preventDefault();
        if (total === 0) return;
        commit(key === "Home" ? 0 : total - 1, "keyboard");
        return;
      }

      if (
        (key === "p" ||
          key === "P" ||
          key === "n" ||
          key === "N") &&
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        // Ctrl+P/N are unguarded by composition, matching Obsidian.
        event.preventDefault();
        if (total === 0) return;
        const down = key === "n" || key === "N";
        commit(step(down ? 1 : -1, wrap), "keyboard");
      }
    },
    [
      commit,
      items,
      onEscape,
      onSelect,
      onTab,
      pageSize,
      selectedIndex,
      step,
      total,
      wrap,
    ],
  );

  return {
    selectedIndex,
    scrollRequest,
    setSelectedIndex,
    hover,
    reset,
    requestScroll,
    onKeyDown,
    selectNext,
    selectPrev,
  };
}
