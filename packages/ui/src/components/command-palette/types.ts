import type React from "react";

export interface CommandItemProps {
  id: string;
  name: string;
  icon?: React.ReactNode;
  shortcut?: string;
  category?: string;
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
  breadcrumbs?: string[];
  onBack?: () => void;
  placeholder?: string;
  emptyText?: string;
}
