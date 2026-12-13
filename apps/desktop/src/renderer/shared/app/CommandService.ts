import type { IDisposable } from "@workspace/utils";
import type { CommandDefinition } from "./types";

export interface ResolvedCommand extends CommandDefinition {
  title: string;
  handler: (...args: unknown[]) => unknown;
}

function resolveHandler(
  command: CommandDefinition,
): ((...args: unknown[]) => unknown) | undefined {
  return command.handler ?? command.run ?? command.action;
}

/**
 * Headless command registry behind `app.commands`. Registration returns a
 * disposable handle; `execute` runs the handler (when its `available` gate
 * passes) and resolves with its result.
 */
export class CommandService {
  private commands = new Map<string, ResolvedCommand>();

  register(command: CommandDefinition): IDisposable;
  register(
    id: string,
    handler: (...args: unknown[]) => unknown,
  ): IDisposable;
  register(
    commandOrId: CommandDefinition | string,
    maybeHandler?: (...args: unknown[]) => unknown,
  ): IDisposable {
    const command: CommandDefinition =
      typeof commandOrId === "string"
        ? { id: commandOrId, handler: maybeHandler }
        : commandOrId;
    const handler = resolveHandler(command);
    if (!handler) {
      throw new Error(
        `[CommandService] command "${command.id}" has no handler`,
      );
    }
    const resolved: ResolvedCommand = {
      ...command,
      title: command.title ?? command.name ?? command.id,
      handler,
    };
    this.commands.set(resolved.id, resolved);
    return {
      dispose: () => {
        if (this.commands.get(resolved.id) === resolved) {
          this.commands.delete(resolved.id);
        }
      },
    };
  }

  unregister(id: string): void {
    this.commands.delete(id);
  }

  has(id: string): boolean {
    return this.commands.has(id);
  }

  get(id: string): ResolvedCommand | undefined {
    return this.commands.get(id);
  }

  list(): ResolvedCommand[] {
    return [...this.commands.values()].map((command) => ({ ...command }));
  }

  async execute(id: string, ...args: unknown[]): Promise<unknown> {
    const command = this.commands.get(id);
    if (!command) return undefined;
    if (command.available && !command.available()) return undefined;
    return command.handler(...args);
  }

  dispose(): void {
    this.commands.clear();
  }
}
