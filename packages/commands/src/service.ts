import type { IDisposable } from "@workspace/utils";
/**
 * CommandService — Centralized command registry (TS service, not React).
 *
 * Architecture: All commands (palette actions, keybinding targets) register
 * here. The service owns metadata (from commands.json) and runtime callbacks
 * (registered by features/shell). It is a plain TS class — no React, no
 * hooks, no JSX. React integration lives in the app layer — CommandPalette reads the service directly.
 *
 * Features register commands in useEffect cleanup patterns. Shell registers
 * commands that depend on runtime hook data. The service never imports from
 * features — it's a leaf dependency.
 */
import { createElement } from "react";
import COMMANDS from "./commands.json";
import { resolveIcon } from "./icons";
import type {
  Command,
  CommandCheckCallback,
  CommandMetadata,
  CommandPaletteStep,
  ContextSubmenuDefinition,
  RankedCommand,
} from "./types";

import { fuzzyMatch } from "./fuzzy";
import { getPinnedCommands } from "./pinned";
import { getRecentCommands, recordRecentCommand } from "./recents";
export class CommandService {
  private commands = new Map<string, Command>();
  private contextSubmenus = new Map<string, ContextSubmenuDefinition>();
  private stepProviders = new Map<string, () => CommandPaletteStep | undefined>();
  private metadataById: Map<string, CommandMetadata> = new Map(
    COMMANDS.map((c) => [c.id, c]),
  );

  registerCommand(
    id: string,
    callback?: (...args: any[]) => void | Promise<void>,
    checkCallback?: CommandCheckCallback,
    getPaletteStep?: () => CommandPaletteStep,
  ): IDisposable {
    const meta = this.metadataById.get(id);
    const name = meta?.name ?? id;
    const category = meta?.category ?? "General";
    const IconComponent = meta?.icon ? resolveIcon(meta.icon) : undefined;
    const icon = IconComponent
      ? createElement(IconComponent, { size: meta?.iconSize ?? 16 })
      : undefined;
    return this.register({
      id,
      name,
      category,
      icon,
      callback,
      checkCallback,
      getPaletteStep,
    });
  }
  register(cmd: Command): IDisposable {
    if (this.commands.has(cmd.id)) {
      console.warn(`Command "${cmd.id}" is already registered. Overwriting.`);
    }
    // Resolve metadata icon names when the registrant passes no React node.
    const meta = this.metadataById.get(cmd.id);
    const IconComponent = cmd.icon ? undefined : meta?.icon ? resolveIcon(meta.icon) : undefined;
    const resolved: Command = {
      ...cmd,
      icon:
        cmd.icon ??
        (IconComponent
          ? createElement(IconComponent, { size: meta?.iconSize ?? 16 })
          : undefined),
    };
    this.commands.set(cmd.id, resolved);
    if (!this.metadataById.has(cmd.id)) {
      this.metadataById.set(cmd.id, {
        id: cmd.id,
        name: cmd.name,
        category: cmd.category,
      });
    }
    return {
      dispose: () => this.unregister(cmd.id),
    };
  }
  registerStepProvider(
    id: string,
    provider: () => CommandPaletteStep | undefined,
  ): void {
    this.stepProviders.set(id, provider);
  }

  registerContextSubmenu(definition: ContextSubmenuDefinition): IDisposable {
    if (this.contextSubmenus.has(definition.id)) {
      console.warn(
        `Context submenu "${definition.id}" is already registered. Overwriting.`,
      );
    }
    this.contextSubmenus.set(definition.id, definition);
    return {
      dispose: () => this.contextSubmenus.delete(definition.id),
    };
  }

  getContextSubmenus(): ContextSubmenuDefinition[] {
    return Array.from(this.contextSubmenus.values());
  }

  unregisterStepProvider(id: string): void {
    this.stepProviders.delete(id);
  }


  unregister(id: string): void {
    this.commands.delete(id);
    this.stepProviders.delete(id);
  }

  /**
   * Dual-phase command execution:
   * - Verifies availability via `checkCallback(true)`.
   * - Invokes `checkCallback(false)` or `callback()`.
   * - Handles synchronous exceptions and promise rejections safely.
   * - Returns `true` if executed, `false` otherwise.
   */
  execute(id: string, ...args: unknown[]): boolean {
    const cmd = this.commands.get(id);
    if (!cmd) return false;

    if (cmd.action) {
      try {
        if (!this.isAvailable(id)) return false;
        const result = cmd.action(...args);
        if (result instanceof Promise) {
          void result
            .then(() => recordRecentCommand(id))
            .catch((err) => {
              console.error(`[CommandService] async command "${id}" failed:`, err);
            });
          return true;
        }
        recordRecentCommand(id);
        return true;
      } catch (err) {
        console.error(`[CommandService] command "${id}" execution threw:`, err);
        return false;
      }
    }

    try {
      if (cmd.checkCallback) {
        const canExecute = this.isAvailable(id);
        if (!canExecute) return false;

        // Dual-phase: checkCallback(false) executes and returns boolean.
        // If it's a legacy 0-arg check or returns true with a separate callback:
        const checkResult = (cmd.checkCallback as any)(false, ...args);
        if (!checkResult) return false;

        if (cmd.callback) {
          const result = cmd.callback(...args);
          if (result instanceof Promise) {
            void result
              .then(() => recordRecentCommand(id))
              .catch((err) => {
                console.error(`[CommandService] async command "${id}" failed:`, err);
              });
            return true;
          }
        }
        recordRecentCommand(id);
        return true;
      }

      if (cmd.callback) {
        const result = cmd.callback(...args);
        if (result instanceof Promise) {
          void result
            .then(() => recordRecentCommand(id))
            .catch((err) => {
              console.error(`[CommandService] async command "${id}" failed:`, err);
            });
          return true;
        }
        recordRecentCommand(id);
        return true;
      }

      return false;
    } catch (err) {
      console.error(`[CommandService] command "${id}" execution threw:`, err);
      return false;
    }
  }

  /** Check whether a command is currently available (checkCallback(true)). */
  isAvailable(id: string): boolean {
    const cmd = this.commands.get(id);
    if (!cmd) return false;
    if (cmd.available) {
      try {
        return Boolean(cmd.available());
      } catch (err) {
        console.warn(`[CommandService] availability predicate threw for "${id}":`, err);
        return false;
      }
    }
    if (!cmd.checkCallback) return true;
    try {
      return Boolean(cmd.checkCallback(true));
    } catch (err) {
      console.warn(`[CommandService] checkCallback threw for command "${id}":`, err);
      return false;
    }
  }

  /** Whether holding down the shortcut triggers repeated executions. */
  isRepeatable(id: string): boolean {
    return Boolean(this.commands.get(id)?.repeatable);
  }
  getPaletteStep(id: string): CommandPaletteStep | undefined {
    const cmd = this.commands.get(id);
    if (!cmd || !this.isAvailable(id)) {
      return undefined;
    }
    const provider = this.stepProviders.get(id);
    if (provider) {
      return provider();
    }
    return cmd.getPaletteStep?.();
  }

  /** O(1) existence check — used by the keybinding hot path. */
  hasCommand(id: string): boolean {
    return this.commands.has(id);
  }

  /**
   * All registered commands, completely unfiltered.
   * MUST be used by Settings -> Hotkeys UI so all commands can be configured.
   */
  getAllCommands(): Command[] {
    return Array.from(this.commands.values());
  }

  /**
   * Available commands filtered by `checkCallback(true)`.
   * Used by Command Palette and execution menus.
   */
  getAvailableCommands(): Command[] {
    return Array.from(this.commands.values()).filter((cmd) =>
      this.isAvailable(cmd.id),
    );
  }

  /** Alias to `getAvailableCommands` for backward compatibility. */
  getCommands(): Command[] {
    return this.getAvailableCommands();
  }

  getRankedCommands(query: string): RankedCommand[] {
    const available = this.getCommands();
    const ranked = query.trim()
      ? fuzzyMatch(available, query, (command) => command.name)
      : available.map((item) => ({ item, score: 0, indices: [] }));
    const pinned = new Map(getPinnedCommands().map((id, index) => [id, index]));
    const recent = new Map(getRecentCommands().map((id, index) => [id, index]));
    const commands = ranked.map(({ item, score, indices }) => ({
      command: item,
      score: score + (pinned.has(item.id) ? 20_000 : 0),
      indices,
      isPinned: pinned.has(item.id),
      isRecent: recent.has(item.id),
    }));

    if (query.trim()) return commands.sort((a, b) => b.score - a.score);
    return commands.sort((a, b) => {
      const aPinned = pinned.get(a.command.id);
      const bPinned = pinned.get(b.command.id);
      if (aPinned !== undefined || bPinned !== undefined) {
        return (aPinned ?? Number.MAX_SAFE_INTEGER) - (bPinned ?? Number.MAX_SAFE_INTEGER);
      }
      const aRecent = recent.get(a.command.id);
      const bRecent = recent.get(b.command.id);
      if (aRecent !== undefined || bRecent !== undefined) {
        return (aRecent ?? Number.MAX_SAFE_INTEGER) - (bRecent ?? Number.MAX_SAFE_INTEGER);
      }
      return a.command.name.localeCompare(b.command.name);
    });
  }


}

export const commandService = new CommandService();
