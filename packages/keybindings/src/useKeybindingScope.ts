import { useEffect, useLayoutEffect, useRef } from "react";

import { useKeybindingService } from "./react";
import type { ScopeKeyHandler } from "./scope";

/**
 * Hotkey → handler map for {@link useKeybindingScope}. Keys use the same
 * grammar as declared command keybindings (`"Escape"`, `"Mod+Shift+P"`).
 */
export type KeybindingScopeBindings = Record<string, ScopeKeyHandler>;

export interface KeybindingScopeOptions {
  /** Debug name for the scope, visible on the scope stack. */
  name?: string;
  /**
   * Block keystrokes from falling through to parent scopes while this scope is
   * mounted. Use for modal overlays; leave false for ambient scopes.
   */
  isolate?: boolean;
  /** Mount the scope only while true. Defaults to true. */
  enabled?: boolean;
}

/**
 * Registers a scoped set of hotkeys on the shared keybinding service for the
 * lifetime of the component.
 *
 * Scope precedence is handled by `ScopeManager` (`scope.ts`): the topmost scope
 * wins, and `isolate` stops the key from reaching background scopes. That is why
 * "close this layer on Escape" is a scoped binding and NOT a
 * `window.addEventListener("keydown")` — a bare window listener cannot know
 * which layer is on top, so nested overlays would all close at once.
 *
 * Handlers are read through a ref, so inline arrow functions do not tear down
 * and re-register the scope on every render; the scope is re-registered only
 * when the set of hotkeys changes.
 *
 * @example
 * useKeybindingScope({ Escape: () => setOpen(false) }, { name: "tag-picker", isolate: true });
 */
export function useKeybindingScope(
  bindings: KeybindingScopeBindings,
  options: KeybindingScopeOptions = {},
): void {
  const { name, isolate = false, enabled = true } = options;
  const service = useKeybindingService();

  const bindingsRef = useRef(bindings);
  useLayoutEffect(() => {
    bindingsRef.current = bindings;
  });

  // Re-register on the *set* of hotkeys, not on each render. Sorted + newline
  // joined so the dependency is a stable primitive.
  const hotkeysSignature = Object.keys(bindings).sort().join("\n");

  useEffect(() => {
    if (!enabled) return;

    const scope = service.pushScope(undefined, name, isolate);
    const hotkeys = hotkeysSignature ? hotkeysSignature.split("\n") : [];
    const unregister = hotkeys.map((hotkey) =>
      scope.register(hotkey, (event) => bindingsRef.current[hotkey]?.(event)),
    );

    return () => {
      for (const off of unregister) off();
      service.popScope(scope);
    };
  }, [service, name, isolate, enabled, hotkeysSignature]);
}
