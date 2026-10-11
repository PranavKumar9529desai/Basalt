/**
 * KeybindingService — Keyboard shortcut registry and dispatcher (TS service).
 *
 * Architecture: Owns all keybinding rules (from keybindings.json) and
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
import { parseHotkey, type ParsedHotkey } from "./hotkey-parser";
import KEYBINDINGS from "./keybindings.json";
import { parseWhen, type WhenEvaluator } from "./when-parser";
import type { ContextValue, Keybinding, WhenContext } from "./types";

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
  /**
   * Combos whose keydown already fired this physical press (CEF workaround).
   *
   * Under CEF, the initial keydown of a registered Chromium accelerator
   * (e.g. Ctrl+Shift+T = "reopen closed tab") is consumed by the browser
   * process before the page sees it — only key-auto-repeat events leak
   * through. `keyup` is never an accelerator, so a combo swallowed on
   * keydown is recovered on keyup. This set dedupes the two paths so a
   * normal combo (fired on keydown) is not fired again on its keyup.
   */
  private firedCombos = new Set<string>();

  constructor() {
    this.bindings = KEYBINDINGS.map((b) => ({ ...b }));
    this.prepared = [];
    this.loadOverrides();
    this.rebuild();
  }

  private rebuild(): void {
    this.prepared = this.getBindings().map((b) => {
      const evaluate = b.when ? parseWhen(b.when) : null;
      const broken =
        b.when !== undefined && b.when.trim() !== "" && evaluate === null;
      if (broken) {
        console.warn(
          `[keybindings] invalid when clause "${b.when}" in binding "${b.key}" — it will never match`,
        );
      }
      return {
        original: b,
        parsed: parseHotkey(b.key),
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
    if (!candidate.key) return undefined;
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
    if (!parseHotkey(key).key) {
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
        if (typeof key === "string" && parseHotkey(key).key) {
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

  registerAction(name: string, handler: () => void): void {
    this.actions.set(name, handler);
  }

  unregisterAction(name: string): void {
    this.actions.delete(name);
  }

  setContext(key: string, value: ContextValue): void {
    this.context[key] = value;
  }

  removeContext(key: string): void {
    delete this.context[key];
  }

  updateContext(values: Partial<WhenContext>): void {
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
    const candidates: PreparedBinding[] = [];

    for (const binding of this.prepared) {
      const keyMatch = event.key.toLowerCase() === binding.parsed.key;
      const modMatch = binding.parsed.cmdOrCtrl
        ? event.ctrlKey || event.metaKey
        : !event.ctrlKey && !event.metaKey;
      const shiftMatch = binding.parsed.shift
        ? event.shiftKey
        : !event.shiftKey;
      const altMatch = binding.parsed.alt ? event.altKey : !event.altKey;

      if (!keyMatch || !modMatch || !shiftMatch || !altMatch) continue;
      if (binding.broken) continue;
      if (
        binding.original.command &&
        !commandService.hasCommand(binding.original.command)
      )
        continue;
      if (binding.original.action && !this.actions.has(binding.original.action))
        continue;

      candidates.push(binding);
    }

    // Most-specific match wins: a binding whose when-clause evaluates true
    // beats an unconditional one; unconditional bindings are the fallback.
    for (const binding of candidates) {
      if (binding.evaluate && binding.evaluate(this.context))
        return binding.original;
    }
    for (const binding of candidates) {
      if (!binding.evaluate) return binding.original;
    }
    return null;
  }

  execute(binding: Keybinding): void {
    if (binding.command) {
      commandService.execute(binding.command);
    } else if (binding.action) {
      const handler = this.actions.get(binding.action);
      if (handler) handler();
    }
  }

  /**
   * Canonical identity of the combo an event represents, used to dedupe the
   * keydown/keyup pair across the CEF accelerator-swallow workaround.
   * Matches the same modifiers `resolve` checks, plus the (lowercased) key.
   */
  private comboId(event: KeyboardEvent): string {
    return [
      event.ctrlKey || event.metaKey ? "mod" : "",
      event.shiftKey ? "shift" : "",
      event.altKey ? "alt" : "",
      event.key.toLowerCase(),
    ].join("+");
  }

  handleKeydown(event: KeyboardEvent): boolean {
    const id = this.comboId(event);
    // Suppress repeated executions when a hotkey is held.
    // However, if the initial keydown was swallowed by CEF as a browser
    // accelerator, the first event the renderer receives while holding is an
    // auto-repeat (event.repeat === true). Allow that first auto-repeat to
    // fire so holding triggers immediately without waiting for key release.
    if (event.repeat && this.firedCombos.has(id)) return false;

    const binding = this.resolve(event);
    if (import.meta.env.DEV) {
      console.log(
        `[kb-svc] keydown key=${event.key} ctrl=${event.ctrlKey} shift=${event.shiftKey} => ${binding ? "FIRE " + (binding.command ?? binding.action) : "no-match"}`,
      );
    }
    if (!binding) return false;
    event.preventDefault();
    this.firedCombos.add(id);
    this.execute(binding);
    return true;
  }

  /**
   * Keyup counterpart to `handleKeydown`. Two jobs:
   *
   * 1. Dedupe — if this combo already fired on its keydown, clear the latch
   *    and do nothing (the normal, non-accelerator path).
   * 2. Recover — if the keydown never arrived (CEF swallowed it as a browser
   *    accelerator, so only auto-repeat leaked through and was suppressed
   *    above), fire the binding now. `keyup` is never an accelerator, so it
   *    always reaches the page.
   *
   * Returns `true` when it fired (or deduped) a binding, matching the
   * `handleKeydown` contract.
   */
  handleKeyup(event: KeyboardEvent): boolean {
    const id = this.comboId(event);
    const alreadyFired = this.firedCombos.has(id);
    this.firedCombos.delete(id);
    if (alreadyFired) {
      if (import.meta.env.DEV) {
        console.log(`[kb-svc] keyup key=${event.key} => deduped (fired on keydown)`);
      }
      return true;
    }

    const binding = this.resolve(event);
    if (import.meta.env.DEV) {
      console.log(
        `[kb-svc] keyup key=${event.key} ctrl=${event.ctrlKey} shift=${event.shiftKey} => ${binding ? "FIRE " + (binding.command ?? binding.action) : "no-match"}`,
      );
    }
    if (!binding) return false;
    event.preventDefault();
    this.execute(binding);
    return true;
  }
}

export const keybindingService = new KeybindingService();
