/* eslint-disable jsx-a11y/prefer-tag-over-role -- custom styled listbox/option rows with icons, checkboxes, drag handles, and drill-down have no native select/option equivalent */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { targetIndexForSlots, type DragSlot } from "../../lib/dragTarget";
import { deriveSearchLabel } from "../../lib/search-label";
import { useListReflow } from "../../lib/useListReflow";
import { cn } from "../../lib/utils";
import { Icon } from "../icons";
import { sashBorder } from "../sash";
import { Button } from "../ui/button";
import { SearchInput } from "../ui/search-input";
import { reorderIds } from "./reorder";
import { SearchablePickerRow } from "./SearchablePickerRow";
import type {
  SearchablePickerOption,
  SearchablePickerProps,
  SearchablePickerSubView,
} from "./types";

function matchesQuery(option: SearchablePickerOption, normalized: string): boolean {
  if (!normalized) return true;
  const haystack = option.keywords
    ? `${option.label} ${option.keywords}`.toLowerCase()
    : option.label.toLowerCase();
  return haystack.includes(normalized);
}

/**
 * Bounded, keyboard-navigable searchable picker with multi-select checkboxes,
 * create-on-miss, active-items drag-reorder, drill-down sub-views, and
 * pinned footer actions.
 */
export function SearchablePicker({
  options,
  mode = "single",
  selectedId,
  selectedIds,
  onSelect,
  onToggle,
  closeOnSelect,
  onClose,
  onCreate,
  createLabel,
  activeItems,
  activeLabel,
  inactiveLabel,
  onReorderActive,
  beforeList,
  onDrillDown,
  footerActions,
  emptyMessage = "No matching items",
  searchPlaceholder,
  searchLabel,
  listLabel = "Options",
  filterThreshold = 0,
  maxHeightClassName = "max-h-96",
  autoFocus = true,
  onEscape,
  onArrowLeft,
  className,
}: SearchablePickerProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [subViewStack, setSubViewStack] = useState<SearchablePickerSubView[]>([]);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const currentSubView = subViewStack[subViewStack.length - 1];
  const parentTitle =
    subViewStack.length > 1 ? subViewStack[subViewStack.length - 2]!.title : listLabel;

  const popSubView = () => {
    setSubViewStack((prev) => prev.slice(0, -1));
  };

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const totalOptionCount = (activeItems?.length ?? 0) + options.length;
  const showSearch = totalOptionCount > filterThreshold || Boolean(onCreate);
  const resolvedPlaceholder = searchPlaceholder ?? (onCreate ? "Find or create…" : "Search…");
  const shouldCloseOnSelect = closeOnSelect ?? mode === "single";
  const selectedSet = useMemo(() => new Set(selectedIds ?? []), [selectedIds]);

  const filteredActive = useMemo(
    () => (activeItems ?? []).filter((item) => matchesQuery(item, normalizedQuery)),
    [activeItems, normalizedQuery],
  );
  const filteredOptions = useMemo(
    () => options.filter((item) => matchesQuery(item, normalizedQuery)),
    [options, normalizedQuery],
  );
  const allFiltered = useMemo(
    () => [...filteredActive, ...filteredOptions],
    [filteredActive, filteredOptions],
  );

  const canReorder = Boolean(onReorderActive && !normalizedQuery && filteredActive.length > 1);

  // Survivors of an active-list reorder slide via the shared reflow beat;
  // disabled while filtering so search does not animate rows in and out.
  useListReflow(
    listRef,
    filteredActive.map((item) => item.id),
    Boolean(activeItems) && !trimmedQuery,
  );

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    },
    [],
  );

  const showCreateRow = useMemo(() => {
    if (!onCreate || trimmedQuery.length === 0) return false;
    const existsInActive = (activeItems ?? []).some(
      (item) => item.label.trim().toLowerCase() === normalizedQuery,
    );
    const existsInOptions = options.some(
      (item) => item.label.trim().toLowerCase() === normalizedQuery,
    );
    return !existsInActive && !existsInOptions;
  }, [onCreate, trimmedQuery, normalizedQuery, activeItems, options]);

  const totalNavigableCount = allFiltered.length + (showCreateRow ? 1 : 0);
  const clampedIndex =
    totalNavigableCount === 0 ? -1 : Math.min(activeIndex, totalNavigableCount - 1);

  useEffect(() => {
    if (!autoFocus || currentSubView) return;
    const timer = setTimeout(() => {
      if (showSearch) {
        inputRef.current?.focus();
      } else {
        listRef.current?.focus();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [autoFocus, showSearch, currentSubView]);

  useEffect(() => {
    if (clampedIndex < 0) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-picker-index="${clampedIndex}"]`,
    );
    activeEl?.scrollIntoView?.({ block: "nearest" });
  }, [clampedIndex]);

  const activateOption = (option: SearchablePickerOption) => {
    if (option.disabled) return;
    if (mode === "multi") {
      const nextSelected = !selectedSet.has(option.id);
      onToggle?.(option, nextSelected);
      onSelect?.(option);
      if (shouldCloseOnSelect) onClose?.();
      return;
    }
    onSelect?.(option);
    if (shouldCloseOnSelect) onClose?.();
  };

  const handleDrillDown = (option: SearchablePickerOption) => {
    if (option.subView) {
      setSubViewStack((prev) => [...prev, option.subView!]);
      return;
    }
    if (option.hasSubView) {
      onDrillDown?.(option);
    }
  };

  const triggerCreate = () => {
    if (!onCreate || !trimmedQuery) return;
    onCreate(trimmedQuery);
    setQuery("");
    setActiveIndex(0);
    if (shouldCloseOnSelect) onClose?.();
  };

  const handleDragHandlePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    fromIndex: number,
  ) => {
    if (!onReorderActive || !activeItems || event.button !== 0 || dragCleanupRef.current) return;
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const startY = event.clientY;
    let currentIds = activeItems.map((item) => item.id);
    let activated = false;
    let ghost: HTMLElement | null = null;
    let frozenSlots: DragSlot[] = [];

    const removeGhost = () => {
      ghost?.remove();
      ghost = null;
    };

    const activate = () => {
      activated = true;
      setDraggingIndex(fromIndex);
      // Freeze slot geometry now: hit-testing live rects while the preview
      // reorders feeds the animation back into detection and oscillates.
      frozenSlots = Array.from(
        listRef.current?.querySelectorAll<HTMLElement>("[data-picker-active-index]") ?? [],
      ).map((row) => {
        const rect = row.getBoundingClientRect();
        return { start: rect.top, size: rect.height };
      });
      const sourceRow = listRef.current?.querySelector<HTMLElement>(
        `[data-picker-active-index="${fromIndex}"]`,
      );
      if (!sourceRow) return;
      const rect = sourceRow.getBoundingClientRect();
      ghost = sourceRow.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-reflow-key");
      ghost.setAttribute("aria-hidden", "true");
      for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
      ghost.setAttribute("inert", "");
      ghost.style.position = "fixed";
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      ghost.style.margin = "0";
      ghost.style.pointerEvents = "none";
      ghost.style.zIndex = "80";
      ghost.style.background = "var(--sat-surface-3)";
      ghost.style.borderRadius = "var(--sat-radius-sm)";
      ghost.style.boxShadow = "0 4px 16px rgb(0 0 0 / 0.35)";
      document.body.appendChild(ghost);
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!activated) {
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return;
        activate();
      }
      if (ghost) {
        ghost.style.transform = `translate(${moveEvent.clientX - startX}px, ${moveEvent.clientY - startY}px)`;
      }
      const targetIndex = targetIndexForSlots(frozenSlots, moveEvent.clientY, fromIndex);
      if (targetIndex !== fromIndex) {
        currentIds = reorderIds(currentIds, fromIndex, targetIndex);
        onReorderActive(currentIds);
        fromIndex = targetIndex;
        setDraggingIndex(targetIndex);
      }
    };

    const cleanupDrag = () => {
      removeGhost();
      setDraggingIndex(null);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", cleanupDrag);
      document.removeEventListener("pointercancel", cleanupDrag);
      if (dragCleanupRef.current === cleanupDrag) dragCleanupRef.current = null;
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", cleanupDrag);
    document.addEventListener("pointercancel", cleanupDrag);
    dragCleanupRef.current = cleanupDrag;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (
      event.altKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      canReorder &&
      activeItems &&
      clampedIndex >= 0 &&
      clampedIndex < filteredActive.length
    ) {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === "ArrowUp" ? -1 : 1;
      const targetIndex = clampedIndex + delta;
      if (targetIndex >= 0 && targetIndex < filteredActive.length) {
        onReorderActive?.(
          reorderIds(
            activeItems.map((item) => item.id),
            clampedIndex,
            targetIndex,
          ),
        );
        setActiveIndex(targetIndex);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (totalNavigableCount > 0) {
        setActiveIndex(
          (prev) => (Math.min(prev, totalNavigableCount - 1) + 1) % totalNavigableCount,
        );
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (totalNavigableCount > 0) {
        setActiveIndex(
          (prev) =>
            (Math.min(prev, totalNavigableCount - 1) - 1 + totalNavigableCount) %
            totalNavigableCount,
        );
      }
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      if (totalNavigableCount > 0) setActiveIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      if (totalNavigableCount > 0) setActiveIndex(totalNavigableCount - 1);
      return;
    }
    if (event.key === "ArrowRight") {
      const highlighted = clampedIndex >= 0 ? allFiltered[clampedIndex] : undefined;
      if (highlighted && (highlighted.subView || highlighted.hasSubView)) {
        event.preventDefault();
        event.stopPropagation();
        handleDrillDown(highlighted);
      }
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !showSearch)) {
      if (clampedIndex >= 0 && clampedIndex < allFiltered.length && allFiltered[clampedIndex]) {
        event.preventDefault();
        event.stopPropagation();
        activateOption(allFiltered[clampedIndex]);
      } else if (showCreateRow && clampedIndex === allFiltered.length) {
        event.preventDefault();
        event.stopPropagation();
        triggerCreate();
      }
      return;
    }
    if (event.key === "Escape") {
      if (query) {
        event.preventDefault();
        event.stopPropagation();
        setQuery("");
        setActiveIndex(0);
      } else if (onEscape) {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      if (onArrowLeft) {
        event.preventDefault();
        event.stopPropagation();
        onArrowLeft();
      }
      return;
    }
    event.stopPropagation();
  };

  if (currentSubView) {
    return (
      <div
        data-searchable-picker="true"
        data-searchable-picker-subview={currentSubView.id}
        className={cn("flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-1", className)}
      >
        <div className="flex items-center gap-1 border-b border-[var(--sat-layout-border)] pb-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`Back to ${parentTitle}`}
            onClick={popSubView}
            className="h-6 px-1.5 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            <Icon name="chevron-left" size={14} />
            <span>{currentSubView.title}</span>
          </Button>
        </div>
        {currentSubView.render ? (
          currentSubView.render(popSubView)
        ) : currentSubView.picker ? (
          <SearchablePicker
            {...currentSubView.picker}
            onEscape={popSubView}
            onArrowLeft={popSubView}
            className="w-full"
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-searchable-picker="true"
      className={cn("flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-1", className)}
    >
      {showSearch && (
        <div className={cn("w-full pb-1", sashBorder("bottom"))}>
          <SearchInput
            ref={inputRef}
            className="border-transparent dark:bg-transparent"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onClear={() => {
              setQuery("");
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
            onKeyDown={handleKeyDown}
            placeholder={resolvedPlaceholder}
            aria-label={searchLabel ?? deriveSearchLabel(resolvedPlaceholder)}
            aria-controls={listId}
            aria-activedescendant={
              clampedIndex >= 0 ? `${listId}-option-${clampedIndex}` : undefined
            }
          />
        </div>
      )}

      {beforeList}

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={showSearch ? -1 : 0}
        aria-label={listLabel}
        onKeyDown={handleKeyDown}
        data-searchable-picker-list="true"
        className={cn(
          "flex flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain outline-hidden",
          maxHeightClassName,
        )}
      >
        {allFiltered.length === 0 && !showCreateRow ? (
          <div className="px-2 py-3 text-center sat-type-compact text-[var(--sat-text-muted)]">
            {emptyMessage}
          </div>
        ) : (
          <>
            {filteredActive.length > 0 && (
              <>
                {activeLabel && (
                  <div className="px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]">
                    {activeLabel}
                  </div>
                )}
                {filteredActive.map((option, index) => (
                  <SearchablePickerRow
                    key={option.id}
                    id={`${listId}-option-${index}`}
                    option={option}
                    index={index}
                    activeIndex={index}
                    mode={mode}
                    isHighlighted={index === clampedIndex}
                    isSelected={
                      mode === "multi" ? selectedSet.has(option.id) : selectedId === option.id
                    }
                    isDragging={draggingIndex === index}
                    canReorder={canReorder}
                    onHighlight={setActiveIndex}
                    onActivate={activateOption}
                    onDrillDown={handleDrillDown}
                    onDragHandlePointerDown={handleDragHandlePointerDown}
                  />
                ))}
              </>
            )}

            {filteredOptions.length > 0 && (
              <>
                {inactiveLabel && (
                  <div className="px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]">
                    {inactiveLabel}
                  </div>
                )}
                {filteredOptions.map((option, offsetIndex) => {
                  const index = filteredActive.length + offsetIndex;
                  return (
                    <SearchablePickerRow
                      key={option.id}
                      id={`${listId}-option-${index}`}
                      option={option}
                      index={index}
                      mode={mode}
                      isHighlighted={index === clampedIndex}
                      isSelected={
                        mode === "multi" ? selectedSet.has(option.id) : selectedId === option.id
                      }
                      onHighlight={setActiveIndex}
                      onActivate={activateOption}
                      onDrillDown={handleDrillDown}
                    />
                  );
                })}
              </>
            )}

            {showCreateRow && (
              <Button
                id={`${listId}-option-${allFiltered.length}`}
                type="button"
                role="option"
                variant="ghost"
                tabIndex={-1}
                aria-selected={clampedIndex === allFiltered.length}
                data-picker-index={allFiltered.length}
                onMouseEnter={() => setActiveIndex(allFiltered.length)}
                onClick={triggerCreate}
                className={cn(
                  "h-7 w-full justify-start gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-body font-normal text-[var(--sat-accent-primary)]",
                  clampedIndex === allFiltered.length && "bg-[var(--sat-surface-3)]",
                )}
              >
                <Icon name="plus" size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {createLabel ? createLabel(trimmedQuery) : `Create "${trimmedQuery}"`}
                </span>
              </Button>
            )}
          </>
        )}
      </div>

      {footerActions && footerActions.length > 0 && (
        <div
          data-searchable-picker-footer="true"
          className="flex flex-col gap-0.5 border-t border-[var(--sat-layout-border)] pt-1"
        >
          {footerActions.map((action) => (
            <Button
              key={action.id}
              type="button"
              variant="ghost"
              disabled={action.disabled}
              onClick={action.onSelect}
              className={cn(
                "h-7 w-full justify-start gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-body font-normal",
                action.variant === "destructive"
                  ? "text-[var(--sat-state-danger)] hover:text-[var(--sat-state-danger)]"
                  : "text-[var(--sat-text-primary)]",
              )}
            >
              {action.icon && (
                <Icon
                  name={action.icon}
                  size={14}
                  className={cn(
                    "shrink-0",
                    action.variant === "destructive"
                      ? "text-[var(--sat-state-danger)]"
                      : "text-[var(--sat-text-muted)]",
                  )}
                />
              )}
              <span className="min-w-0 flex-1 truncate text-left">{action.label}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
