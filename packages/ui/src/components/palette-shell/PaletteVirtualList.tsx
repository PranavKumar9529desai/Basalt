import { useVirtualizer } from "@tanstack/react-virtual";
import React, { memo, useCallback, useEffect, useRef } from "react";
import { useListReflow } from "../../lib/useListReflow";
import type { PaletteScrollRequest } from "./usePaletteController";

export interface PaletteExtraRow {
  /** DOM id of the option element rendered by the surface. */
  id: string;
  /** Trailing row renderer; receives selection state and the click selector. */
  render: (
    isSelected: boolean,
    onSelect: (event?: React.MouseEvent<HTMLElement>) => void,
  ) => React.ReactNode;
}

export interface PaletteVirtualListProps<T> {
  items: T[];
  selectedIndex: number;
  getItemKey: (item: T) => string;
  renderItem: (item: T, isSelected: boolean, optionId: string, onSelect: () => void) => React.ReactNode;
  onSelect: (item: T) => void;
  /** Extra trailing rows rendered inside the same scroll/listbox contract. */
  extraRows?: readonly PaletteExtraRow[];
  onSelectExtra?: (
    index: number,
    event?: React.MouseEvent<HTMLElement>,
  ) => void;
  /** Pointer hover selection (total index, including extra rows). */
  onHoverIndex?: (index: number) => void;
  /**
   * Request-driven scrolling. Supplying this (including null) scrolls the
   * list only for keyboard/reflow requests, leaving pointer hover in place.
   * Omit it for the legacy selectedIndex-driven behavior.
   */
  scrollRequest?: PaletteScrollRequest | null;
  emptyText?: string;
  maxHeight?: number;
  id?: string;
  ariaLabel?: string;
  estimateSize?: number;
  /** Lets a surface skip reflow while its result source is changing. */
  reflowEnabled?: boolean;
}

interface PaletteVirtualRowProps<T> {
  item: T;
  index: number;
  isSelected: boolean;
  optionId: string;
  renderItem: PaletteVirtualListProps<T>["renderItem"];
  onSelectByIndex: (index: number) => void;
}

/** One virtualized row. Memoized so a selection change only re-renders the
 *  rows whose selected flag flipped; the click handler is created here from
 *  the stable index handler instead of a fresh lambda per row per render. */
function PaletteVirtualRowInner<T>({
  item,
  index,
  isSelected,
  optionId,
  renderItem,
  onSelectByIndex,
}: PaletteVirtualRowProps<T>) {
  return (
    <>{renderItem(item, isSelected, optionId, () => onSelectByIndex(index))}</>
  );
}

const PaletteVirtualRow = memo(
  PaletteVirtualRowInner,
) as typeof PaletteVirtualRowInner;

export function PaletteVirtualList<T>({
  items,
  selectedIndex,
  getItemKey,
  renderItem,
  onSelect,
  extraRows = [],
  onSelectExtra,
  onHoverIndex,
  scrollRequest,
  emptyText = "No results found",
  maxHeight = 320,
  id = "palette-listbox",
  ariaLabel = "Suggestions",
  estimateSize = 40,
  reflowEnabled = true,
}: PaletteVirtualListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);
  const extraRowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const keys = items.map(getItemKey);
  const totalRows = items.length + extraRows.length;
  const requestControlled = scrollRequest !== undefined;

  const handleSelectByIndex = useCallback(
    (index: number) => {
      const item = items[index];
      if (item !== undefined) onSelect(item);
    },
    [items, onSelect],
  );

  // Stable hover/select handler identities let memoized rows skip re-rendering
  // when only the selected index changed.
  const onHoverRef = useRef(onHoverIndex);
  onHoverRef.current = onHoverIndex;
  const handleHoverByIndex = useCallback((index: number) => {
    onHoverRef.current?.(index);
  }, []);
  const handleSelectExtra = useCallback(
    (index: number, event?: React.MouseEvent<HTMLElement>) => {
      onSelectExtra?.(index, event);
    },
    [onSelectExtra],
  );

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    measureElement: (element) =>
      Math.max(estimateSize, element.getBoundingClientRect().height),
    overscan: 8,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 600, height: maxHeight },
  });

  const scrollToRow = useCallback(
    (index: number) => {
      if (index < 0 || index >= totalRows) return;
      if (index < items.length) {
        // Scrolling a row that is already visible costs a measure + a scroll
        // write on every keystroke; the common case is selection at the top.
        const range = virtualizer.range;
        const inView =
          range !== null &&
          index >= range.startIndex &&
          index <= range.endIndex;
        if (!inView) virtualizer.scrollToIndex(index, { align: "auto" });
        return;
      }
      const extra = extraRowRefs.current[index - items.length];
      if (!extra) return;
      if (typeof extra.scrollIntoView === "function") {
        extra.scrollIntoView({ block: "nearest" });
        return;
      }
      const container = parentRef.current;
      if (!container) return;
      const offsets = container.getBoundingClientRect?.();
      const rowRect = extra.getBoundingClientRect?.();
      if (!offsets || !rowRect) return;
      if (rowRect.bottom > offsets.bottom) {
        container.scrollTop += rowRect.bottom - offsets.bottom;
      } else if (rowRect.top < offsets.top) {
        container.scrollTop -= offsets.top - rowRect.top;
      }
    },
    [items.length, totalRows, virtualizer],
  );

  useEffect(() => {
    if (requestControlled) return;
    if (
      items.length === 0 ||
      selectedIndex < 0 ||
      selectedIndex >= totalRows
    ) {
      return;
    }
    scrollToRow(selectedIndex);
  }, [
    selectedIndex,
    items.length,
    totalRows,
    requestControlled,
    scrollToRow,
  ]);

  useEffect(() => {
    if (!requestControlled || !scrollRequest) return;
    scrollToRow(scrollRequest.index);
  }, [scrollRequest, requestControlled, scrollToRow, totalRows]);

  // Resize can collapse focus rows offscreen; keep the active row visible
  // without turning pointer hover into a scroll.
  const selectedRef = useRef(selectedIndex);
  selectedRef.current = selectedIndex;
  useEffect(() => {
    const container = parentRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    let frame: number | null = null;
    const observer = new ResizeObserver(() => {
      if (typeof requestAnimationFrame !== "function") return;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        const index = selectedRef.current;
        if (index < 0 || index >= totalRows) return;
        if (index < items.length) {
          const range = virtualizer.range;
          if (!range) return;
          if (index >= range.startIndex && index <= range.endIndex) return;
        }
        scrollToRow(index);
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [items.length, totalRows, scrollToRow, virtualizer]);

  useListReflow(parentRef, keys, reflowEnabled);

  const extraSelectedIndex = selectedIndex - items.length;
  const activeExtra =
    extraSelectedIndex >= 0 ? extraRows[extraSelectedIndex] : undefined;
  const activeDescendant =
    selectedIndex >= 0 && selectedIndex < items.length
      ? `${id}-item-${selectedIndex}`
      : activeExtra?.id;

  return (
    <div
      ref={parentRef}
      tabIndex={-1}
      id={id}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized list container; no native element accepts arbitrary rows
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={activeDescendant}
      // A reserved gutter keeps the list (and its rows) from shifting 10px
      // horizontally every time the result count crosses the scroll threshold.
      className="min-h-0 shrink overflow-y-auto overflow-x-hidden basalt-slim-scroll [scrollbar-gutter:stable]"
      style={{ maxHeight }}
    >
      {items.length === 0 ? (
        <div className="px-4 py-8 text-center sat-type-body text-[var(--sat-text-muted)]">
          <p>{emptyText}</p>
        </div>
      ) : (
        <div className="px-2">
          <div
            style={{
              height: virtualizer.getTotalSize(),
              position: "relative",
              width: "100%",
            }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const item = items[vItem.index];
              if (!item) return null;
              const isSelected = vItem.index === selectedIndex;
              const optionId = `${id}-item-${vItem.index}`;

              return (
                <div
                  key={getItemKey(item)}
                  ref={virtualizer.measureElement}
                  data-index={vItem.index}
                  data-reflow-key={getItemKey(item)}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                  onPointerMove={(event) => {
                    if (event.pointerType !== "touch") {
                      handleHoverByIndex(vItem.index);
                    }
                  }}
                  onMouseMove={() => handleHoverByIndex(vItem.index)}
                >
                  <PaletteVirtualRow
                    item={item}
                    index={vItem.index}
                    isSelected={isSelected}
                    optionId={optionId}
                    renderItem={renderItem}
                    onSelectByIndex={handleSelectByIndex}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
      {extraRows.length > 0 && (
        <div className="px-2">
          {extraRows.map((extra, extraIndex) => {
            const rowIndex = items.length + extraIndex;
            return (
              <div
                key={extra.id}
                ref={(node) => {
                  extraRowRefs.current[extraIndex] = node;
                }}
                onPointerMove={(event) => {
                  if (event.pointerType !== "touch") {
                    handleHoverByIndex(rowIndex);
                  }
                }}
                onMouseMove={() => handleHoverByIndex(rowIndex)}
              >
                {extra.render(
                  selectedIndex === rowIndex,
                  (event) => handleSelectExtra(extraIndex, event),
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
