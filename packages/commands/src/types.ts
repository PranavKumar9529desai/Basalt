import type React from "react";

export interface CommandMetadata {
  id: string;
  name: string;
  category?: string;
  icon?: string;
  iconSize?: number;
}

export interface CommandPaletteOption {
  id: string;
  name: string;
  icon?: React.ReactNode;
  category?: string;
  isRecent?: boolean;
  /** Optional inline badge rendered after the name (e.g. the active vault). */
  badge?: string;
  onSelect: () => void | CommandPaletteStep | Promise<void | CommandPaletteStep>;
}

export interface CommandPaletteStep {
  id: string;
  title: string;
  placeholder?: string;
  emptyText?: string;
  loadItems: () => CommandPaletteOption[] | Promise<CommandPaletteOption[]>;
}

export interface RankedCommand {
  command: Command;
  score: number;
  indices: number[];
  isPinned: boolean;
  isRecent: boolean;
}

export interface Command extends Omit<CommandMetadata, "icon"> {
  icon?: React.ReactNode;
  callback: () => void | Promise<void>;
  checkCallback?: () => boolean;
  getPaletteStep?: () => CommandPaletteStep;
  /** Command stays available in reading (preview) mode. Default false: an
   *  editor command is only listed/executed while an editing surface owns the
   *  focus. */
  allowPreview?: boolean;
}
