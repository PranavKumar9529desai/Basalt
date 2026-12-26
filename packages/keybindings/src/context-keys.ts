import type { ContextValue } from "./types";

/** The first-party keybinding context catalogue shared by producers and bindings. */
export const ContextKey = {
  EditorFocused: "editorFocused",
  ModalOpen: "modalOpen",
  ViewMode: "viewMode",
  EditorHasSelection: "editorHasSelection",
} as const;

export type ContextKey = (typeof ContextKey)[keyof typeof ContextKey];

export type ContextUpdate = Partial<Record<ContextKey, ContextValue>>;

const CONTEXT_KEYS: readonly string[] = Object.freeze([
  ContextKey.EditorFocused,
  ContextKey.ModalOpen,
  ContextKey.ViewMode,
  ContextKey.EditorHasSelection,
]);

export function isContextKey(key: string): key is ContextKey {
  return CONTEXT_KEYS.includes(key);
}
