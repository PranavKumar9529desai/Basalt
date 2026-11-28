import type { IDisposable } from "@workspace/utils";
/**
 * KeybindingService — Keyboard shortcut registry and dispatcher (TS service).
 *
 * Architecture: Owns all keybinding rules (declared with their commands) and
 * evaluates "when" clauses against a mutable context map. On keydown,
 * finds the matching binding, checks its when condition, and either
 * executes a registered action or delegates to CommandService.execute().
 *
 * This is a plain TS class — no React. React integration is via
 * KeybindingProvider (DI wrapper) and KeybindingListener (mounts the
 * global keydown handler). Features set context values (editorFocused,
 * modalOpen) via setContext(); the service never imports from features.
 */
import { commandService } from "@workspace/commands";
import { ContextKey, type ContextUpdate, isContextKey } from "./context-keys";
import { parseHotkey, type ParsedHotkey } from "./hotkey-parser";
import {
  isInputFocused,
  matchesHotkey,
  shouldIgnoreKeyboardEvent,
} from "./matcher";
import { Scope, scopeManager } from "./scope";
import type { ContextValue, Keybinding, WhenContext } from "./types";
import { parseWhen, type WhenEvaluator, whenClauseKeys } from "./when-parser";
interface PreparedBinding {
  original: Keybinding;
  parsed: ParsedHotkey;
  /** when-clause evaluator; `null` = unconditional (always active). */
  evaluate: WhenEvaluator | null;
  /** True when a when clause failed to compile — never matches. */
  broken: boolean;
}
const OVERRIDES_STORAGE_KEY = "basalt.hotkey-overrides";

export class KeybindingService {
  private bindings: Keybinding[];
  private context: WhenContext = {};
  private actions = new Map<string, () => void>();
  /** Parsed + compiled cache; rebuilt only when bindings change. */
  private prepared: PreparedBinding[];
  /** Custom per-command hotkey overrides, persisted to localStorage. */
  private customBindings = new Map<string, string>();
  /** Commands whose keybinding is explicitly removed. */
  private unbound = new Set<string>();

  constructor() {
    this.bindings = [];
    this.prepared = [];
    this.loadOverrides();
    this.rebuild();
  }

  private reportClauseDiagnostic(binding: Keybinding, reason: string): void {
    console.warn(
      `[keybindings] when clause "${binding.when}" in binding "${binding.key}" is invalid (${reason}) — it will never match`,
    );
  }

  private rebuild(): void {
    this.prepared = this.getBindings().map((b) => {
      const parsed = parseHotkey(b.key);
      if (!parsed.valid) {
        console.warn(
          `[keybindings] invalid hotkey "${b.key}" — it will never match`,
        );
      }
      const clause = b.when?.trim() ? b.when : null;
      const evaluate = clause ? parseWhen(clause) : null;
      const keys = clause ? whenClauseKeys(clause) : null;
      const unknownKey = keys?.find((key) => !isContextKey(key));
      const broken =
        clause !== null && (evaluate === null || unknownKey !== undefined);
      if (broken) {
        this.reportClauseDiagnostic(
          b,
          unknownKey
            ? `unregistered context key "${unknownKey}"`
            : "malformed clause",
        );
      }
      return {
        original: b,
        parsed,
        evaluate,
        broken,
      };
    });
  }

  register(binding: Keybinding): void {
    this.bindings.push(binding);
    this.rebuild();
  }

  unregister(key: string): void {
    this.bindings = this.bindings.filter((b) => b.key !== key);
    this.rebuild();
  }

  /**
   * Effective bindings: defaults with per-command custom overrides applied,
   * unbound commands removed. Used by the matcher and the Hotkeys UI.
   */
  getBindings(): Keybinding[] {
    return this.bindings
      .filter((b) => !b.command || !this.unbound.has(b.command))
      .map((b) =>
        b.command && this.customBindings.has(b.command)
          ? { ...b, key: this.customBindings.get(b.command)! }
          : b,
      );
  }

  /** Effective hotkey bound to a command, or undefined when unbound. */
  bindingForCommand(commandId: string): Keybinding | undefined {
    return this.getBindings().find((b) => b.command === commandId);
  }

  /**
   * Command whose effective binding collides with `key` (same key + same
   * modifiers), excluding `excludeCommand`. Undefined = free.
   */
  conflictsWith(key: string, excludeCommand?: string): string | undefined {
    const candidate = parseHotkey(key);
    if (!candidate.valid) return undefined;
    for (const b of this.getBindings()) {
      if (!b.command || b.command === excludeCommand) continue;
      const other = parseHotkey(b.key);
      if (
        other.key === candidate.key &&
        other.cmdOrCtrl === candidate.cmdOrCtrl &&
        other.shift === candidate.shift &&
        other.alt === candidate.alt
      ) {
        return b.command;
      }
    }
    return undefined;
  }

  /**
   * Replace a command's keybinding. Validates the hotkey, persists the
   * override, rebuilds the matcher cache, and reports conflicts (which
   * are allowed — resolution is most-specific-first).
   */
  setCustomBinding(
    commandId: string,
    key: string,
  ): { ok: true; conflict?: string } | { ok: false; error: string } {
    if (!parseHotkey(key).valid) {
      return { ok: false, error: `Invalid hotkey "${key}".` };
    }
    this.customBindings.set(commandId, key);
    this.unbound.delete(commandId);
    this.persistOverrides();
    this.rebuild();
    const conflict = this.conflictsWith(key, commandId);
    return conflict ? { ok: true, conflict } : { ok: true };
  }

  /** Remove a command's keybinding entirely (no default fallback). */
  unbind(commandId: string): void {
    if (!this.unbound.has(commandId) && !this.customBindings.has(commandId)) {
      return;
    }
    this.unbound.add(commandId);
    this.customBindings.delete(commandId);
    this.persistOverrides();
    this.rebuild();
  }

  /** Restore a command to its default keybinding. */
  resetBinding(commandId: string): void {
    if (!this.unbound.has(commandId) && !this.customBindings.has(commandId)) {
      return;
    }
    this.unbound.delete(commandId);
    this.customBindings.delete(commandId);
    this.persistOverrides();
    this.rebuild();
  }

  /** True when the command deviates from its default keybinding. */
  hasCustomBinding(commandId: string): boolean {
    return this.unbound.has(commandId) || this.customBindings.has(commandId);
  }

  private loadOverrides(): void {
    try {
      const raw =
        typeof localStorage === "undefined"
          ? null
          : localStorage.getItem(OVERRIDES_STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as {
        overrides?: Record<string, string>;
        unbound?: string[];
      };
      for (const [id, key] of Object.entries(data.overrides ?? {})) {
        if (typeof key === "string" && parseHotkey(key).valid) {
          this.customBindings.set(id, key);
        }
      }
      for (const id of data.unbound ?? []) this.unbound.add(id);
    } catch {
      // Corrupt override storage is ignored; defaults apply.
    }
  }

  private persistOverrides(): void {
    try {
      localStorage.setItem(
        OVERRIDES_STORAGE_KEY,
        JSON.stringify({
          overrides: Object.fromEntries(this.customBindings),
          unbound: Array.from(this.unbound),
        }),
      );
    } catch {
      // Storage unavailable — in-memory overrides still apply this session.
    }
  }
  pushScope(scope?: Scope, name?: string, isolate = false): Scope {
    return scopeManager.pushScope(scope, name, isolate);
  }

  popScope(scope?: Scope): boolean {
    return scopeManager.popScope(scope);
  }

  getScopeManager() {
    return scopeManager;
  }

  registerAction(name: string, handler: () => void): IDisposable {
    this.actions.set(name, handler);
    return {
      dispose: () => this.unregisterAction(name),
    };
  }

  unregisterAction(name: string): void {
    this.actions.delete(name);
  }
  setContext(key: ContextKey, value: ContextValue): void {
    this.context[key] = value;
  }

  removeContext(key: ContextKey): void {
    delete this.context[key];
  }

  updateContext(values: ContextUpdate): void {
    Object.assign(this.context, values);
  }

  getContext(): Readonly<WhenContext> {
    return { ...this.context };
  }

  evaluateWhen(when?: string): boolean {
    if (!when) return true;
    const evaluator = parseWhen(when);
    if (!evaluator) return false;
    return evaluator(this.context);
  }

  resolve(event: KeyboardEvent): Keybinding | null {
    return this.resolveInContext(event, this.context);
  }

  private resolveInContext(
    event: KeyboardEvent,
    context: WhenContext,
  ): Keybinding | null {
    if (shouldIgnoreKeyboardEvent(event)) {
      return null;
    }

    const candidates: PreparedBinding[] = [];

    for (const binding of this.prepared) {
      if (!matchesHotkey(binding.parsed, event)) continue;
      if (binding.broken) continue;
      if (
        binding.original.command &&
        !commandService.hasCommand(binding.original.command)
      ) {
        continue;
      }
      if (binding.original.action && !this.actions.has(binding.original.action)) {
        continue;
      }

      candidates.push(binding);
    }

    // Most-specific match wins: a binding whose when-clause evaluates true
    // beats an unconditional one; unconditional bindings are the fallback.
    for (const binding of candidates) {
      if (binding.evaluate && binding.evaluate(context)) {
        return binding.original;
      }
    }
    for (const binding of candidates) {
      if (!binding.evaluate) return binding.original;
    }
    return null;
  }

  execute(binding: Keybinding): boolean {
    try {
      if (binding.command) {
        return commandService.execute(binding.command);
      } else if (binding.action) {
        const handler = this.actions.get(binding.action);
        if (handler) {
          handler();
          return true;
        }
      }
      return false;
    } catch (err) {
      console.error(`[KeybindingService] action execution threw:`, err);
      return false;
    }
  }

  handleKeydown(event: KeyboardEvent): boolean {
    if (shouldIgnoreKeyboardEvent(event)) {
      return false;
    }

    // 1. Hierarchical scope stack takes precedence (e.g. active modal trapping Escape)
    if (scopeManager.handleKey(event)) {
      return true;
    }

    // 2. If the active scope is marked isolated, do not leak background keybindings
    if (scopeManager.currentScope().isolate) {
      return false;
    }

    const inputFocused = isInputFocused();
    // While an input holds focus, the editor has no text focus. Compiled clauses
    // read that fact from the evaluated context rather than from their text.
    const context: WhenContext = inputFocused
      ? { ...this.context, [ContextKey.EditorFocused]: false }
      : this.context;
    const binding = this.resolveInContext(event, context);
    if (!binding) return false;

    // 3. Repeat gating: only commands marked repeatable may repeat when held down
    if (event.repeat) {
      const isRepeatable = binding.command
        ? commandService.isRepeatable(binding.command)
        : false;
      if (!isRepeatable) return false;
    }

    // 4. Input element protection for native editing and navigation in text inputs
    if (inputFocused) {
      const key = binding.key.toLowerCase();
      if (
        !binding.when &&
        (key.includes("arrow") || key === "f2" || key === "escape")
      ) {
        return false;
      }
    }

    const executed = this.execute(binding);
    if (!executed) return false;

    event.preventDefault();
    return true;
  }

}

export const keybindingService = new KeybindingService();
