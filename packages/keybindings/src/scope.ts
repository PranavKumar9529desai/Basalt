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

  handleKey(event: KeyboardEvent): boolean {
    for (const b of this.bindings) {
      if (matchesHotkey(b.hotkey, event)) {
        const result = b.handler(event);
        // Returning false means the handler did not consume the event;
        // returning true or void/undefined means it handled it and stops propagation.
        if (result !== false) {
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

  handleKey(event: KeyboardEvent): boolean {
    return this.currentScope().handleKey(event);
  }
}

export const scopeManager = new ScopeManager();
