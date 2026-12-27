import type { KeybindingService, ScopeKeyHandler } from "@workspace/keybindings/pure";
import type { IDisposable } from "@workspace/utils/pure";

/**
 * Owns one isolated keymap scope per open overlay. The host calls `open` when
 * an overlay enters the stack and `close`/`clear`/`dispose` when it leaves, so
 * sibling modals ref-count modal context without clobbering each other.
 */
export type OverlayKeyHandlers = Readonly<Record<string, ScopeKeyHandler>>;

export interface OverlayKeymapScopes {
  open(id: string, kind: string, onEscape?: ScopeKeyHandler, keys?: OverlayKeyHandlers): void;
  close(id: string): void;
  clear(): void;
  dispose(): void;
}

export function createOverlayKeymapScopes(
  keymap: KeybindingService | undefined,
): OverlayKeymapScopes {
  const scopes = new Map<string, IDisposable>();

  const close = (id: string): void => {
    const scope = scopes.get(id);
    if (!scope) return;
    scopes.delete(id);
    scope.dispose();
  };

  return {
    open(id, kind, onEscape, keys) {
      if (!keymap) return;
      close(id);
      scopes.set(id, keymap.pushModalScope(`overlay:${kind}`, onEscape, keys));
    },
    close,
    clear() {
      for (const id of Array.from(scopes.keys())) close(id);
    },
    dispose() {
      for (const id of Array.from(scopes.keys())) close(id);
      scopes.clear();
    },
  };
}
