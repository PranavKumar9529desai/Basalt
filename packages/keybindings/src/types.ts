export interface Keybinding {
  /** Key combination, e.g. "CmdOrCtrl+F", "Ctrl+S", "Escape" */
  key: string;
  /** Optional: command id to execute. If omitted, action is required. */
  command?: string;
  /** Optional: pure action name to run. Used for non-command keybindings. */
  action?: string;
  /** Optional: when clause. If omitted, always active. */
  when?: string;
}

export interface Hotkey {
  modifiers: string[];
  key: string;
}

export interface ParsedHotkey {
  key: string;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  cmdOrCtrl: boolean;
  /** False when the binding has no key or an unknown modifier. */
  valid: boolean;
}

export type ContextValue = boolean | string | number;

export type WhenContext = Record<string, ContextValue>;
