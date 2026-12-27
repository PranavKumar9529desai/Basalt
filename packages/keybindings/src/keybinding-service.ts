import type { IDisposable } from "@workspace/utils/pure";
/**
 * KeybindingService — Keyboard shortcut registry and dispatcher (TS service).
 *
 * Architecture: Owns all keybinding rules (declared with their commands) and
 * evaluates "when" clauses against a mutable context map. On keydown,
 * finds the matching binding, checks its when condition, and either
 * executes a registered action or delegates to CommandService.execute().
 *
 * This is a plain TS class — no React. The shell mounts the single window
 * keydown listener and forwards events to handleKeydown(); OverlayHost owns
 * per-modal scopes via pushModalScope() (ref-counted ContextKey.ModalOpen).
 * The service never imports from features or host runtime.
 */
import { type CommandService } from "@workspace/commands/pure";
import { ContextKey, type ContextUpdate, isContextKey } from "./context-keys";
import { parseHotkey, type ParsedHotkey } from "./hotkey-parser";
import {
  isInputFocused,
  matchesHotkey,
  shouldIgnoreKeyboardEvent,
} from "./matcher";
import { Scope, ScopeManager, type ScopeKeyHandler } from "./scope";
import type {
  ContextValue,
  HotkeyFileEntry,
  HotkeyPersistence,
  Keybinding,
  WhenContext,
} from "./types";
import { parseWhen, type WhenEvaluator, whenClauseKeys } from "./when-parser";
interface PreparedBinding {
  original: Keybinding;
  parsed: ParsedHotkey;
  /** when-clause evaluator; `null` = unconditional (always active). */
  evaluate: WhenEvaluator | null;
  /** True when a when clause failed to compile — never matches. */
  broken: boolean;
}
export interface KeybindingServiceOptions {
  readonly commands: CommandService;
  readonly scopeManager?: ScopeManager;
}

export class KeybindingService {
  private bindings: Keybinding[];
  private context: WhenContext = {};
  private actions = new Map<string, () => void>();
  /** Parsed + compiled cache; rebuilt only when bindings change. */
  private prepared: PreparedBinding[];
  /** Custom hotkeys per command, replacing or adding to defaults. */
  private customBindings = new Map<string, string[]>();
  /** Commands whose keybinding is explicitly removed. */
  private unbound = new Set<string>();
  private persistence: HotkeyPersistence | undefined;
  private persistenceGeneration = 0;
  private readonly commands: CommandService;
  private readonly scopes: ScopeManager;
  private modalScopeDepth = 0;

  constructor(options: KeybindingServiceOptions) {
    this.commands = options.commands;
    this.scopes = options.scopeManager ?? new ScopeManager();
    this.bindings = [];
    this.prepared = [];
    this.rebuild();
  }

  getCommandService(): CommandService {
    return this.commands;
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
   * Effective bindings: defaults with custom hotkeys applied, unbound commands
   * removed, and custom hotkeys for otherwise-unbound commands added. Used by
   * the matcher and the Hotkeys UI.
   */
  getBindings(): Keybinding[] {
    const defaults = this.bindings
      .filter((b) => !b.command || !this.unbound.has(b.command))
      .map((b) => {
        const custom = b.command ? this.customBindings.get(b.command) : undefined;
        return custom?.length ? { ...b, key: custom[0] } : b;
      });
    const bound = new Set(
      defaults.filter((b) => b.command).map((b) => b.command),
    );
    const added: Keybinding[] = [];
    for (const [command, keys] of this.customBindings) {
      if (!bound.has(command)) {
        for (const key of keys) added.push({ key, command });
      }
    }
    return [...defaults, ...added];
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
   * Replace a command's custom hotkeys. An unbound command gains a real
   * binding rather than silently reporting success. Conflicts are allowed;
   * resolution is most-specific-first.
   */
  setCustomBinding(
    commandId: string,
    key: string,
  ): { ok: true; conflict?: string } | { ok: false; error: string } {
    if (!parseHotkey(key).valid) {
      return { ok: false, error: `Invalid hotkey "${key}".` };
    }
    if (!this.commands.hasCommand(commandId)) {
      return { ok: false, error: `Unknown command "${commandId}".` };
    }
    this.customBindings.set(commandId, [key]);
    this.unbound.delete(commandId);
    this.rebuild();
    const resolved = this.bindingForCommand(commandId);
    if (resolved?.key !== key) {
      this.customBindings.delete(commandId);
      this.rebuild();
      return { ok: false, error: `Binding for "${commandId}" did not resolve.` };
    }
    this.persist();
    const conflict = this.conflictsWith(key, commandId);
    return conflict ? { ok: true, conflict } : { ok: true };
  }

  /** Remove a command's keybinding entirely (no default fallback). */
  unbind(commandId: string): void {
    this.unbound.add(commandId);
    this.customBindings.delete(commandId);
    this.rebuild();
    this.persist();
  }

  /** Restore a command to its default keybinding. */
  resetBinding(commandId: string): void {
    if (!this.unbound.has(commandId) && !this.customBindings.has(commandId)) {
      return;
    }
    this.unbound.delete(commandId);
    this.customBindings.delete(commandId);
    this.rebuild();
    this.persist();
  }

  /** True when the command deviates from its default keybinding. */
  hasCustomBinding(commandId: string): boolean {
    return this.unbound.has(commandId) || this.customBindings.has(commandId);
  }

  /** Install the vault-backed storage seam and load persisted overrides. */
  installPersistence(persistence: HotkeyPersistence): void {
    this.persistence = persistence;
    void this.loadPersisted();
  }

  /** Reload overrides after the active vault changes. */
  reloadPersistence(): void {
    void this.loadPersisted();
  }

  private async loadPersisted(): Promise<void> {
    const generation = ++this.persistenceGeneration;
    try {
      const entries = (await this.persistence?.load()) ?? [];
      if (generation !== this.persistenceGeneration) return;
      const overrides = new Map<string, string[]>();
      const unbound = new Set<string>();
      for (const entry of entries) {
        if (typeof entry?.command !== "string" || !Array.isArray(entry.hotkeys)) {
          continue;
        }
        const keys = entry.hotkeys.filter(
          (key): key is string => typeof key === "string" && parseHotkey(key).valid,
        );
        if (keys.length === 0) unbound.add(entry.command);
        else overrides.set(entry.command, keys);
      }
      this.customBindings = overrides;
      this.unbound = unbound;
      this.rebuild();
    } catch (error) {
      console.error("[keybindings] failed to load hotkey overrides:", error);
    }
  }

  private toFileEntries(): HotkeyFileEntry[] {
    const commands = new Set([...this.customBindings.keys(), ...this.unbound]);
    return [...commands].map((command) => ({
      command,
      hotkeys: this.unbound.has(command)
        ? []
        : (this.customBindings.get(command) ?? []),
    }));
  }

  private persist(): void {
    if (!this.persistence) return;
    this.persistenceGeneration++;
    void this.persistence.save(this.toFileEntries()).catch((error) => {
      console.error("[keybindings] failed to save hotkey overrides:", error);
    });
  }
  pushScope(scope?: Scope, name?: string, isolate = false): Scope {
    return this.scopes.pushScope(scope, name, isolate);
  }

  popScope(scope?: Scope): boolean {
    return this.scopes.popScope(scope);
  }

  /**
   * Push an isolated modal scope and ref-count `ContextKey.ModalOpen` across
   * overlapping modals. Disposing one modal leaves siblings and their scopes
   * untouched; the context clears only after the last modal scope pops.
   */
  pushModalScope(
    name = "modal",
    onEscape?: ScopeKeyHandler,
    keys?: Readonly<Record<string, ScopeKeyHandler>>,
  ): IDisposable {
    const scope = this.pushScope(undefined, name, true);
    const offBindings: Array<() => void> = [];
    if (onEscape) offBindings.push(scope.register("Escape", onEscape));
    if (keys) {
      for (const [key, handler] of Object.entries(keys)) {
        offBindings.push(scope.register(key, handler));
      }
    }
    this.modalScopeDepth += 1;
    if (this.modalScopeDepth === 1) {
      this.setContext(ContextKey.ModalOpen, true);
    }
    let disposed = false;
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        for (const off of offBindings) off();
        this.popScope(scope);
        if (this.modalScopeDepth === 0) return;
        this.modalScopeDepth -= 1;
        if (
          this.modalScopeDepth === 0 &&
          this.context[ContextKey.ModalOpen] === true
        ) {
          this.setContext(ContextKey.ModalOpen, false);
        }
      },
    };
  }

  getScopeManager(): ScopeManager {
    return this.scopes;
  }

  clearContext(): void {
    this.context = {};
  }

  resetForVaultSwitch(): void {
    this.modalScopeDepth = 0;
    this.clearContext();
    this.scopes.reset();
    this.reloadPersistence();
  }

  dispose(): void {
    this.persistenceGeneration += 1;
    this.persistence = undefined;
    this.bindings = [];
    this.prepared = [];
    this.customBindings.clear();
    this.unbound.clear();
    this.actions.clear();
    this.context = {};
    this.modalScopeDepth = 0;
    this.scopes.reset();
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
        !this.commands.hasCommand(binding.original.command)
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
        return this.commands.execute(binding.command);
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
    if (event.defaultPrevented || shouldIgnoreKeyboardEvent(event)) {
      return false;
    }

    // 1. Hierarchical scope stack takes precedence (e.g. active modal trapping Escape)
    if (this.scopes.handleKey(event)) {
      return true;
    }

    // 2. If the active scope is marked isolated, do not leak background keybindings
    // unless the matched binding explicitly opts into bypassing isolation.
    const isolated = this.scopes.currentScope().isolate;

    const inputFocused = isInputFocused();
    // While an input holds focus, the editor has no text focus. Compiled clauses
    // read that fact from the evaluated context rather than from their text.
    const context: WhenContext = inputFocused
      ? { ...this.context, [ContextKey.EditorFocused]: false }
      : this.context;
    const binding = this.resolveInContext(event, context);
    if (!binding) return false;
    if (isolated && !binding.bypassIsolation) {
      return false;
    }

    // 3. Repeat gating: only commands marked repeatable may repeat when held down
    if (event.repeat) {
      const isRepeatable = binding.command
        ? this.commands.isRepeatable(binding.command)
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

export function createKeybindingService(
  options: KeybindingServiceOptions,
): KeybindingService {
  return new KeybindingService(options);
}
