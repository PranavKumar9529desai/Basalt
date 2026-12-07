import { SearchablePicker } from "../searchable-picker";
import type { FilterablePickerProps } from "./types";

const DEFAULT_FILTER_THRESHOLD = 8;

/**
 * Thin compatibility wrapper over `SearchablePicker` for callers not yet
 * migrated to `SearchablePicker` directly.
 */
export function FilterablePicker({
  options,
  onSelect,
  emptyMessage = "No matching items",
  searchPlaceholder = "Filter…",
  listLabel = "Options",
  filterThreshold = DEFAULT_FILTER_THRESHOLD,
  maxHeightClassName = "max-h-64",
  autoFocus = true,
  onEscape,
  onArrowLeft,
  className,
}: FilterablePickerProps) {
  return (
    <SearchablePicker
      options={options}
      onSelect={onSelect}
      emptyMessage={emptyMessage}
      searchPlaceholder={searchPlaceholder}
      listLabel={listLabel}
      filterThreshold={filterThreshold}
      maxHeightClassName={maxHeightClassName}
      /* eslint-disable-next-line jsx-a11y/no-autofocus -- forwards FilterablePickerProps.autoFocus to SearchablePicker */
      autoFocus={autoFocus}
      onEscape={onEscape}
      onArrowLeft={onArrowLeft}
      className={className}
    />
  );
}
