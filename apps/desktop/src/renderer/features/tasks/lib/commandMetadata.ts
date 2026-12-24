import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandId,
} from "@workspace/commands";

export type TaskCommandActionKey =
  | "toggleDoneInSelection"
  | "cycleStatusAtCursor"
  | "openCreate"
  | "openEditAtCursor"
  | "postponeAtCursor";

export interface TaskCommandActions {
  hasTaskAtCursor(): boolean;
  toggleDoneInSelection(): void;
  cycleStatusAtCursor(): void;
  openCreate(): void;
  openEditAtCursor(): void;
  postponeAtCursor(): void;
}

export interface TaskCommandMetadata {
  readonly id: CommandId;
  readonly available: "always" | "hasTaskAtCursor";
  readonly action: TaskCommandActionKey;
  readonly defaultKeybinding?: string;
  readonly when?: string;
}

/** Pure task command metadata shared by runtime and the legacy CM6 facade. */
export const TASK_COMMAND_METADATA: readonly TaskCommandMetadata[] = [
  {
    id: "tasks:toggle",
    available: "hasTaskAtCursor",
    action: "toggleDoneInSelection",
    defaultKeybinding: "CmdOrCtrl+Enter",
    when: "editorFocused",
  },
  {
    id: "editor:toggle-task",
    available: "hasTaskAtCursor",
    action: "toggleDoneInSelection",
  },
  {
    id: "tasks:cycle-status",
    available: "hasTaskAtCursor",
    action: "cycleStatusAtCursor",
  },
  {
    id: "tasks:create",
    available: "always",
    action: "openCreate",
  },
  {
    id: "tasks:edit",
    available: "always",
    action: "openEditAtCursor",
  },
  {
    id: "tasks:set-priority",
    available: "always",
    action: "openEditAtCursor",
  },
  {
    id: "tasks:set-due-date",
    available: "always",
    action: "openEditAtCursor",
  },
  {
    id: "tasks:set-scheduled",
    available: "always",
    action: "openEditAtCursor",
  },
  {
    id: "tasks:postpone",
    available: "hasTaskAtCursor",
    action: "postponeAtCursor",
  },
];

export function createTaskCommandDeclarations(
  actions: TaskCommandActions,
): CommandDeclaration[] {
  return TASK_COMMAND_METADATA.map((metadata) =>
    commandDeclaration(metadata.id, {
      available:
        metadata.available === "always"
          ? () => true
          : actions.hasTaskAtCursor,
      action: actions[metadata.action],
      ...(metadata.defaultKeybinding
        ? { defaultKeybinding: metadata.defaultKeybinding }
        : {}),
      ...(metadata.when ? { when: metadata.when } : {}),
    }),
  );
}
