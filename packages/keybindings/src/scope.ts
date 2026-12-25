import { matchesHotkey } from "./matcher";
import { parseHotkey } from "./hotkey-parser";
import type { ParsedHotkey } from "./types";

export type ScopeKeyHandler = (event: KeyboardEvent) => boolean | void;

interface ScopeBinding {
  hotkey: ParsedHotkey;
  keyString: string;
  handler: ScopeKeyHandler;
}

export class Scope {
  private bindings: ScopeBinding[] = [];

  constructor(
    public readonly parent: Scope | null = null,
    public readonly name?: string,
    public readonly isolate: boolean = false,
  ) {}

  register(
    hotkey: string,
    handler: ScopeKeyHandler,
  ): () => void {
    const parsed = parseHotkey(hotkey);
    const item: ScopeBinding = { hotkey: parsed, keyString: hotkey, handler };
    this.bindings.push(item);
    return () => {
      const idx = this.bindings.indexOf(item);
      if (idx !== -1) {
        this.bindings.splice(idx, 1);
      }
    };
  }

  getBindings(): readonly ScopeBinding[] {
    return this.bindings;
  }

  handleKey(event: KeyboardEvent): boolean {
    for (const b of this.bindings) {
      if (matchesHotkey(b.hotkey, event)) {
        try {
          const result = b.handler(event);
          if (result !== false) {
            event.preventDefault();
            event.stopPropagation();
            return true;
          }
        } catch (err) {
          console.error(`[Scope] handler threw for "${b.keyString}":`, err);
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
      }
    }

    if (!this.isolate && this.parent) {
      return this.parent.handleKey(event);
    }

    return false;
  }
}

export class ScopeManager {
  private stack: Scope[];

  constructor(public readonly rootScope: Scope = new Scope(null, "root")) {
    this.stack = [rootScope];
  }

  currentScope(): Scope {
    return this.stack[this.stack.length - 1] ?? this.rootScope;
  }

  pushScope(scope?: Scope, name?: string, isolate = false): Scope {
    const nextScope = scope ?? new Scope(this.currentScope(), name, isolate);
    this.stack.push(nextScope);
    return nextScope;
  }

  popScope(scope?: Scope): boolean {
    if (this.stack.length <= 1) return false;
    if (scope) {
      const idx = this.stack.lastIndexOf(scope);
      if (idx > 0) {
        this.stack.splice(idx, 1);
        return true;
      }
      return false;
    }
    this.stack.pop();
    return true;
  }

  reset(): void {
    this.stack = [this.rootScope];
  }

  handleKey(event: KeyboardEvent): boolean {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const scope = this.stack[i]!;
      let handled = false;

      for (const b of scope.getBindings()) {
        if (matchesHotkey(b.hotkey, event)) {
          try {
            const result = b.handler(event);
            if (result !== false) {
              event.preventDefault();
              event.stopPropagation();
              handled = true;
              break;
            }
          } catch (err) {
            console.error(`[ScopeManager] handler threw for "${b.keyString}":`, err);
            event.preventDefault();
            event.stopPropagation();
            handled = true;
            break;
          }
        }
      }

      if (handled) return true;
      if (scope.isolate) {
        // Isolated scope prevents keystrokes from falling through to background scopes
        break;
      }
    }
    return false;
  }
}

export function createScopeManager(rootScope?: Scope): ScopeManager {
  return new ScopeManager(rootScope);
}

/**
 * Legacy process-wide singleton retained solely for unowned callers outside
 * ticket #623. Prefer `createScopeManager()` / host-owned instances.
 */
export const scopeManager = new ScopeManager();
