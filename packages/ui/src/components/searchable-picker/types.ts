import type { ReactNode } from "react";
import type { IconName } from "../icons";

export interface SearchablePickerSubView {
  id: string;
  title: string;
  /** Custom sub-view content; receives a `back` callback to pop the stack. */
  render?: (back: () => void) => ReactNode;
  /** Declarative nested picker configuration. */
  picker?: Omit<SearchablePickerProps, "onEscape" | "onArrowLeft">;
}

export interface SearchablePickerOption {
  id: string;
  label: string;
  icon?: IconName;
  keywords?: string;
  description?: string;
  trailing?: ReactNode;
  disabled?: boolean;
  /** Shows a `>` drill-down button; triggers `subView` or `onDrillDown`. */
  hasSubView?: boolean;
  subView?: SearchablePickerSubView;
}

export interface SearchablePickerFooterAction {
  id: string;
  label: string;
  icon?: IconName;
  variant?: "default" | "destructive";
  disabled?: boolean;
  onSelect: () => void;
}

export type SearchablePickerMode = "single" | "multi";

export interface SearchablePickerProps {
  options: readonly SearchablePickerOption[];
  mode?: SearchablePickerMode;
  selectedId?: string;
  selectedIds?: readonly string[];
  onSelect?: (option: SearchablePickerOption) => void;
  onToggle?: (option: SearchablePickerOption, nextSelected: boolean) => void;
  /** Controls whether selecting an item invokes `onClose` (defaults to true in single, false in multi). */
  closeOnSelect?: boolean;
  onClose?: () => void;
  /** Enables "Find or create…" empty-state / create-on-miss row when query has no exact match. */
  onCreate?: (query: string) => void;
  createLabel?: (query: string) => string;
  /** Optional active-items section shown above the main list, with optional drag-reorder. */
  activeItems?: readonly SearchablePickerOption[];
  activeLabel?: string;
  inactiveLabel?: string;
  onReorderActive?: (nextOrder: readonly string[]) => void;
  /** Content rendered between the search field and the list. */
  beforeList?: ReactNode;
  /** Imperative drill-down callback when an option has `hasSubView` without an inline `subView`. */
  onDrillDown?: (option: SearchablePickerOption) => void;
  footerActions?: readonly SearchablePickerFooterAction[];
  emptyMessage?: string;
  searchPlaceholder?: string;
  /** Accessible name for the search field; defaults to the label derived from the search placeholder. */
  searchLabel?: string;
  listLabel?: string;
  /** Minimum option count before showing the search input (defaults to 0, showing the input for any list). */
  filterThreshold?: number;
  maxHeightClassName?: string;
  autoFocus?: boolean;
  onEscape?: () => void;
  onArrowLeft?: () => void;
  className?: string;
}
