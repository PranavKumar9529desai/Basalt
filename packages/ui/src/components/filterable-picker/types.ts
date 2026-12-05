import type { IconName } from "../icons";

export interface PickerOption {
  id: string;
  label: string;
  icon?: IconName;
  keywords?: string;
}

export interface FilterablePickerProps {
  options: readonly PickerOption[];
  onSelect: (option: PickerOption) => void;
  emptyMessage?: string;
  searchPlaceholder?: string;
  listLabel?: string;
  filterThreshold?: number;
  maxHeightClassName?: string;
  autoFocus?: boolean;
  onEscape?: () => void;
  onArrowLeft?: () => void;
  className?: string;
}
