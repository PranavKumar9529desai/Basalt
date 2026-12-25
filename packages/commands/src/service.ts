import type { IDisposable } from "@workspace/utils/pure";
import COMMANDS from "./commands.json";
import { resolveIconName } from "@workspace/icons";
import type {
  Command,
  CommandMetadata,
  CommandPaletteStep,
  ContextSubmenuDefinition,
  RankedCommand,
} from "./types";
import { fuzzyMatch } from "@workspace/utils/pure";
import { getPinnedCommands } from "./pinned";
import { getRecentCommands, recordRecentCommand } from "./recents";

const MAX_RANKED_COMMANDS = 100;
const COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function orderedKnownIds(
  ids: readonly string[],
  available: ReadonlyMap<string, { command: Command; index: number }>,
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const id of ids) {
    if (seen.has(id) || !available.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

export interface CommandServiceOptions {
  readonly getPinned?: () => readonly string[];
  readonly getRecents?: () => readonly string[];
  readonly recordRecent?: (id: string) => void;
}

export class CommandService {
  private commands = new Map<string, Command>();
  private contextSubmenus = new Map<string, ContextSubmenuDefinition>();
  private stepProviders = new Map<string, () => CommandPaletteStep | undefined>();
  private metadataById: Map<string, CommandMetadata> = new Map(
    COMMANDS.map((entry) => [entry.id, entry]),
  );
  private readonly getPinned: () => readonly string[];
  private readonly getRecents: () => readonly string[];
  private readonly recordRecent: (id: string) => void;

  constructor(options: CommandServiceOptions = {}) {
    this.getPinned = options.getPinned ?? getPinnedCommands;
    this.getRecents = options.getRecents ?? getRecentCommands;
    this.recordRecent = options.recordRecent ?? recordRecentCommand;
  }

  dispose(): void {
    this.commands.clear();
    this.contextSubmenus.clear();
    this.stepProviders.clear();
  }

  register(cmd: Command): IDisposable {
    if (this.commands.has(cmd.id)) {
      console.warn(`Command "${cmd.id}" is already registered. Overwriting.`);
    }
    const meta = this.metadataById.get(cmd.id);
    const iconName = resolveIconName(cmd.icon) ?? resolveIconName(meta?.icon);
    const resolved: Command = {
      ...cmd,
      icon: iconName,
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
          .then(() => this.recordRecent(id))
          .catch((err) => {
            console.error(`[CommandService] async command "${id}" failed:`, err);
          });
        return true;
      }
      this.recordRecent(id);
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
    const available = this.getAvailableCommands();
    const byId = new Map(available.map((command, index) => [command.id, { command, index }]));
    const pinnedIds = orderedKnownIds(this.getPinned(), byId);
    const pinnedSet = new Set(pinnedIds);
    const knownRecentIds = orderedKnownIds(this.getRecents(), byId);
    const recentSet = new Set(knownRecentIds);
    const recentIds = knownRecentIds.filter((id) => !pinnedSet.has(id));

    if (query.trim()) {
      const matches = fuzzyMatch(available, query, (command) => command.name);
      return matches
        .map(({ item, score, indices }) => ({
          command: item,
          // Sub-unit length tie-break for equal fuzzy scores.
          score: score + 1 / (item.name.length + 1),
          indices,
          isPinned: pinnedSet.has(item.id),
          isRecent: recentSet.has(item.id),
          registrationIndex: byId.get(item.id)?.index ?? 0,
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            a.registrationIndex - b.registrationIndex,
        )
        .slice(0, MAX_RANKED_COMMANDS)
        .map(({ command, score, indices, isPinned, isRecent }) => ({
          command,
          score,
          indices,
          isPinned,
          isRecent,
        }));
    }

    const ordered: Command[] = [];
    for (const id of pinnedIds) {
      const command = byId.get(id)?.command;
      if (command) ordered.push(command);
    }
    for (const id of recentIds) {
      const command = byId.get(id)?.command;
      if (command) ordered.push(command);
    }
    const tail = available
      .filter((command) => !pinnedSet.has(command.id) && !recentSet.has(command.id))
      .map((command) => ({ command, index: byId.get(command.id)?.index ?? 0 }))
      .sort(
        (a, b) =>
          COLLATOR.compare(a.command.name, b.command.name) ||
          a.index - b.index,
      );
    for (const entry of tail) ordered.push(entry.command);

    return ordered.slice(0, MAX_RANKED_COMMANDS).map((command) => ({
      command,
      score: 0,
      indices: [],
      isPinned: pinnedSet.has(command.id),
      isRecent: recentSet.has(command.id),
    }));
  }
}

export function createCommandService(
  options?: CommandServiceOptions,
): CommandService {
  return new CommandService(options);
}

/**
 * Legacy process-wide singleton retained solely for unowned callers outside
 * ticket #623. Prefer `createCommandService()` / host-owned instances.
 */
export const commandService = new CommandService();
