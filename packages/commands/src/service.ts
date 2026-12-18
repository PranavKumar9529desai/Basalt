import type { IDisposable } from "@workspace/utils";
import { createElement } from "react";
import COMMANDS from "./commands.json";
import { resolveIcon } from "@workspace/ui/components/icons";
import type {
  Command,
  CommandMetadata,
  CommandPaletteStep,
  ContextSubmenuDefinition,
  RankedCommand,
} from "./types";
import { fuzzyMatch } from "@workspace/utils";
import { getPinnedCommands } from "./pinned";
import { getRecentCommands, recordRecentCommand } from "./recents";

export class CommandService {
  private commands = new Map<string, Command>();
  private contextSubmenus = new Map<string, ContextSubmenuDefinition>();
  private stepProviders = new Map<string, () => CommandPaletteStep | undefined>();
  private metadataById: Map<string, CommandMetadata> = new Map(
    COMMANDS.map((entry) => [entry.id, entry]),
  );

  register(cmd: Command): IDisposable {
    if (this.commands.has(cmd.id)) {
      console.warn(`Command "${cmd.id}" is already registered. Overwriting.`);
    }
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

  execute(id: string, ...args: unknown[]): boolean {
    const cmd = this.commands.get(id);
    if (!cmd || !cmd.action) return false;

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

  isAvailable(id: string): boolean {
    const cmd = this.commands.get(id);
    if (!cmd || !cmd.available) return false;
    try {
      return Boolean(cmd.available());
    } catch (err) {
      console.warn(`[CommandService] availability predicate threw for "${id}":`, err);
      return false;
    }
  }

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

  hasCommand(id: string): boolean {
    return this.commands.has(id);
  }

  getAllCommands(): Command[] {
    return Array.from(this.commands.values());
  }

  getAvailableCommands(): Command[] {
    return Array.from(this.commands.values()).filter((cmd) =>
      this.isAvailable(cmd.id),
    );
  }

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
