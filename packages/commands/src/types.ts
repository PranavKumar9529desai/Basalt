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

export type CommandCallback = (...args: any[]) => void | Promise<void>;
export type CommandCheckCallback = (checking: boolean) => boolean;
export type CommandContextMenuGroup =
  | "navigation"
  | "selection"
  | "clipboard"
  | "extensions";

export interface CommandContextMenuConfig<TCtx = any> {
  group: CommandContextMenuGroup;
  order?: number;
  when?: (ctx: TCtx) => boolean;
}

export interface Command extends Omit<CommandMetadata, "icon"> {
  icon?: React.ReactNode;
  callback?: CommandCallback;
  /**
   * Dual-phase guard (Obsidian model):
   * - checking = true (Palette listing): returns whether the command is available.
   * - checking = false (Execution): executes immediately and returns boolean.
   * Backwards compatible with legacy 0-arg `() => boolean` checks.
   */
  checkCallback?: CommandCheckCallback;
  getPaletteStep?: () => CommandPaletteStep;
  /** Command stays available in reading (preview) mode. Default false. */
  allowPreview?: boolean;
  /** Command stays available while editing properties/frontmatter. Default false. */
  allowProperties?: boolean;
  /** Whether holding down the shortcut triggers repeated executions (e.g. undo, delete line). Default false. */
  repeatable?: boolean;
  /** Optional context-menu placement metadata for editor right-click menu. */
  contextMenu?: CommandContextMenuConfig;
}
