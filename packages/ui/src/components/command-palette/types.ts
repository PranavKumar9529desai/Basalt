import type React from "react";
import type { PaletteScrollRequest } from "../palette-shell/usePaletteController";

export interface CommandItemProps {
  id: string;
  name: string;
  icon?: React.ReactNode;
  shortcut?: string;
  category?: string;
  badge?: string;
  indices?: readonly number[];
  isPinned?: boolean;
  isRecent?: boolean;
  canPin?: boolean;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  items: CommandItemProps[];
  selectedIndex: number;
  onSelect: (item: CommandItemProps) => void;
  onTogglePin?: (item: CommandItemProps) => void;
  isLoading?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  /** Shared keyboard-driven scroll request for the virtual list. */
  scrollRequest?: PaletteScrollRequest | null;
  /** Pointer hover selects a row without requesting a scroll. */
  onHoverIndex?: (index: number) => void;
  onBack?: () => void;
  placeholder?: string;
  emptyText?: string;
}
