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

const registered = new Set<string>(Object.values(ContextKey));

export function isContextKey(key: string): key is ContextKey {
  return registered.has(key);
}
