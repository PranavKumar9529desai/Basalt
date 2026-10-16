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
import type { Command, CommandMetadata, CommandPaletteStep, RankedCommand } from "./types";

import { fuzzyMatch } from "./fuzzy";
import { getPinnedCommands } from "./pinned";
import { getRecentCommands, recordRecentCommand } from "./recents";
export class CommandService {
  private commands = new Map<string, Command>();
  private stepProviders = new Map<string, () => CommandPaletteStep | undefined>();
  private metadataById: Map<string, CommandMetadata> = new Map(
    COMMANDS.map((c) => [c.id, c]),
  );

  registerCommand(
    id: string,
    callback: () => void | Promise<void>,
    checkCallback?: () => boolean,
    getPaletteStep?: () => CommandPaletteStep,
  ): void {
    const meta = this.metadataById.get(id);
    if (!meta) {
      console.warn(`Unknown command id: "${id}". Add it to commands.json.`);
      return;
    }
    const IconComponent = resolveIcon(meta.icon);
    const icon = IconComponent
      ? createElement(IconComponent, { size: meta.iconSize ?? 16 })
      : undefined;
    this.register({ ...meta, icon, callback, checkCallback, getPaletteStep });
  }

  register(cmd: Command): void {
    if (this.commands.has(cmd.id)) {
      console.warn(`Command "${cmd.id}" is already registered. Overwriting.`);
    }
    this.commands.set(cmd.id, cmd);
    if (!this.metadataById.has(cmd.id)) {
      this.metadataById.set(cmd.id, {
        id: cmd.id,
        name: cmd.name,
        category: cmd.category,
      });
    }
  }
  registerStepProvider(
    id: string,
    provider: () => CommandPaletteStep | undefined,
  ): void {
    this.stepProviders.set(id, provider);
  }

  unregisterStepProvider(id: string): void {
    this.stepProviders.delete(id);
  }


  unregister(id: string): void {
    this.commands.delete(id);
    this.stepProviders.delete(id);
  }

  execute(id: string): void {
    const cmd = this.commands.get(id);
    if (cmd && (!cmd.checkCallback || cmd.checkCallback())) {
      // Commands own their error handling; palette dispatch is fire-and-forget.
      const result = cmd.callback();
      void Promise.resolve(result).then(() => recordRecentCommand(id));
    }
  }
  getPaletteStep(id: string): CommandPaletteStep | undefined {
    const cmd = this.commands.get(id);
    if (cmd?.checkCallback && !cmd.checkCallback()) {
      return undefined;
    }
    const provider = this.stepProviders.get(id);
    if (provider) {
      return provider();
    }
    return cmd?.getPaletteStep?.();
  }

  /** O(1) existence check — used by the keybinding hot path. */
  hasCommand(id: string): boolean {
    return this.commands.has(id);
  }

  getCommands(): Command[] {
    return Array.from(this.commands.values()).filter(
      (cmd) => !cmd.checkCallback || cmd.checkCallback(),
    );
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
