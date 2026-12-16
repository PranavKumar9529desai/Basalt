import { useVirtualizer } from "@tanstack/react-virtual";
import React, { memo, useCallback, useEffect, useRef } from "react";
import { useListReflow } from "../../lib/useListReflow";

export interface PaletteVirtualListProps<T> {
  items: T[];
  selectedIndex: number;
  getItemKey: (item: T) => string;
  renderItem: (item: T, isSelected: boolean, optionId: string, onSelect: () => void) => React.ReactNode,
  onSelect: (item: T) => void;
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
    <>
      {renderItem(item, isSelected, optionId, () => onSelectByIndex(index))}
    </>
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
  emptyText = "No results found",
  maxHeight = 320,
  id = "palette-listbox",
  ariaLabel = "Suggestions",
  estimateSize = 40,
  reflowEnabled = true,
}: PaletteVirtualListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);
  const keys = items.map(getItemKey);
  const handleSelectByIndex = useCallback(
    (index: number) => {
      const item = items[index];
      if (item !== undefined) onSelect(item);
    },
    [items, onSelect],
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

  useEffect(() => {
    if (items.length === 0 || selectedIndex < 0 || selectedIndex >= items.length) return;
    // Scrolling a row that is already visible costs a measure + a scroll write
    // on every keystroke; the common case is the selection sitting at the top.
    const range = virtualizer.range;
    const inView =
      range !== null && selectedIndex >= range.startIndex && selectedIndex <= range.endIndex;
    if (!inView) virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
  }, [selectedIndex, items.length, virtualizer]);

  useListReflow(parentRef, keys, reflowEnabled);

  if (items.length === 0) {
    return (
      <div
        id={id}
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized list container; no native element accepts arbitrary rows
        role="listbox"
        aria-label={ariaLabel}
        className="overflow-y-auto px-4 py-8 text-center sat-type-body text-[var(--sat-text-muted)] [scrollbar-gutter:stable]"
      >
        <p>{emptyText}</p>
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      tabIndex={-1}
      id={id}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized list container; no native element accepts arbitrary rows
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={
        selectedIndex >= 0 && selectedIndex < items.length
          ? `${id}-item-${selectedIndex}`
          : undefined
      }
      // A reserved gutter keeps the list (and its rows) from shifting 10px
      // horizontally every time the result count crosses the scroll threshold.
      className="overflow-y-auto overflow-x-hidden px-2 basalt-slim-scroll [scrollbar-gutter:stable]"
      style={{ maxHeight }}
    >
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
  );
}
