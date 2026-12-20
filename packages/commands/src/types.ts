import type React from "react";
import type { IconDescriptor } from "@workspace/ui/components/icons";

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
  icon?: IconDescriptor;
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

/** A picker a context-menu row opens in a nested flyout instead of running
 *  immediately: the row becomes a submenu trigger and its content renders one
 *  shared picker view. Picking runs the command with the option id as its
 *  argument. */
export interface ContextMenuPicker {
  readonly kind: "grid";
  /** Grid column count. */
  readonly columns: number;
  /** Initially highlighted option id. */
  readonly value?: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
}

export interface CommandContextMenuConfig<TCtx = unknown> {
  group: CommandContextMenuGroup;
  /** Optional submenu ID to nest this command under (e.g. "highlight", "heading"). */
  submenu?: string;
  /** Renders this row as a submenu trigger whose flyout is the given picker;
   *  the picked option id is passed to the command action. */
  picker?: ContextMenuPicker;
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
  icon?: IconDescriptor;
  available: () => boolean;
  action: (...args: unknown[]) => void | Promise<void>;
  getPaletteStep?: () => CommandPaletteStep;
  repeatable?: boolean;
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
