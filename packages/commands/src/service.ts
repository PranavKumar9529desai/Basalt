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
import type { Command, CommandMetadata } from "./types";

import { fuzzyMatch } from "./fuzzy";
import { getPinnedCommands } from "./pinned";
import { getRecentCommands, recordRecentCommand } from "./recents";
export class CommandService {
  private commands = new Map<string, Command>();
  private metadataById: Map<string, CommandMetadata> = new Map(
    COMMANDS.map((c) => [c.id, c]),
  );

  registerCommand(
    id: string,
    callback: () => void | Promise<void>,
    checkCallback?: () => boolean,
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
    this.register({ ...meta, icon, callback, checkCallback });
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

  unregister(id: string): void {
    this.commands.delete(id);
  }

  execute(id: string): void {
    const cmd = this.commands.get(id);
    if (cmd && (!cmd.checkCallback || cmd.checkCallback())) {
      // Commands own their error handling; palette dispatch is fire-and-forget.
      const result = cmd.callback();
      void Promise.resolve(result).then(() => recordRecentCommand(id));
    }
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

  getRankedCommands(query: string): Command[] {
    const available = this.getCommands();
    if (query.trim()) {
      return fuzzyMatch(available, query, (command) => command.name).map(({ item }) => item);
    }

    const pinned = new Map(getPinnedCommands().map((id, index) => [id, index]));
    const recent = new Map(getRecentCommands().map((id, index) => [id, index]));
    return [...available].sort((a, b) => {
      const aPinned = pinned.get(a.id);
      const bPinned = pinned.get(b.id);
      if (aPinned !== undefined || bPinned !== undefined) {
        return (aPinned ?? Number.MAX_SAFE_INTEGER) - (bPinned ?? Number.MAX_SAFE_INTEGER);
      }
      const aRecent = recent.get(a.id);
      const bRecent = recent.get(b.id);
      if (aRecent !== undefined || bRecent !== undefined) {
        return (aRecent ?? Number.MAX_SAFE_INTEGER) - (bRecent ?? Number.MAX_SAFE_INTEGER);
      }
      return (a.category ?? "").localeCompare(b.category ?? "") || a.name.localeCompare(b.name);
    });
  }


}

export const commandService = new CommandService();
