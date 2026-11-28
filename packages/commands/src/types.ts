import type React from "react";

/** Menu sections, rendered in this order with a separator between them. */
export const CONTEXT_MENU_GROUP_ORDER = [
  "spelling",
  "link",
  "editor",
  "clipboard",
  "extensions",
] as const;

export type CommandContextMenuGroup = (typeof CONTEXT_MENU_GROUP_ORDER)[number];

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
  onSelect: (query?: string) => void | CommandPaletteStep | Promise<void | CommandPaletteStep>;
}

export interface CommandPaletteStep {
  id: string;
  title: string;
  placeholder?: string;
  emptyText?: string;
  /** Pass the typed query to `onSelect` as a value instead of filtering items. */
  inputMode?: boolean;
  loadItems: () => CommandPaletteOption[] | Promise<CommandPaletteOption[]>;
}

export interface RankedCommand {
  command: Command;
  score: number;
  indices: number[];
  isPinned: boolean;
  isRecent: boolean;
}

type CommandCallback = (...args: any[]) => void | Promise<void>;
export type CommandCheckCallback = (checking: boolean) => boolean;

export interface ContextSubmenuDefinition {
  id: string;
  title: string;
  icon?: React.ReactNode;
  /** Section of a top-level submenu; ignored when `parent` is set. */
  group?: CommandContextMenuGroup;
  /** Position within its section, or within its parent submenu. */
  order?: number;
  /** Nesting parent; children render inside that submenu. */
  parent?: string;
  /** Hides the whole submenu when false (read-only, missing context). */
  when?(ctx: unknown): boolean;
}

export interface CommandContextMenuConfig<TCtx = unknown> {
  group: CommandContextMenuGroup;
  /** Optional submenu ID to nest this command under (e.g. "highlight", "heading"). */
  submenu?: string;
  /** Row label inside the context menu; defaults to `name`. Use it when the
   *  submenu title already carries the verb ("Highlight" → "Red"). */
  label?: string;
  /** Label that depends on what was right-clicked, e.g. `Search for "word"`. */
  labelFor?(ctx: TCtx): string;
  /** Renders a check mark on the row (active block type, highlight colour). */
  checked?(ctx: TCtx): boolean;
  /** Greys the row out instead of hiding it (Cut/Copy with no selection). */
  disabled?(ctx: TCtx): boolean;
  order?: number;
  /** Draws a separator above this row, splitting clusters inside one submenu. */
  separatorBefore?: boolean;
  when?(ctx: TCtx): boolean;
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
  available?: () => boolean;
  action?: (...args: unknown[]) => void | Promise<void>;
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

/** A resolved context-menu row: label/checked/disabled already evaluated. */
export type MenuItemNode =
  | {
      type: "command";
      command: Command;
      label: string;
      checked?: boolean;
      disabled?: boolean;
    }
  | { type: "submenu"; id: string; title: string; icon?: React.ReactNode; children: MenuItemNode[] }
  | { type: "separator" };
