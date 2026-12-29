/**
 * Boot-safe runtime entry (ADR-0150): pure task row service, command
 * metadata, and activation. CM6 command actions and modal UI stay behind the
 * lazy `index.ts` entry.
 */
import type { TaskLineResult } from "@workspace/platform";
import {
  TaskRowService,
  type TaskRowQueriesPort,
} from "./lib/taskRowService";

export {
  createTaskModalStore,
  type TaskModalState,
  type TaskModalStore,
} from "./store";
export {
  createTaskCommandDeclarations,
  TASK_COMMAND_METADATA,
  type TaskCommandActions,
  type TaskCommandMetadata,
} from "./lib/commandMetadata";
export {
  TaskRowService,
  type TaskRowQueriesPort,
} from "./lib/taskRowService";
export {
  createTasksFeatureState,
  installTasksFeatureState,
  type TasksFeatureState,
} from "./lib/tasksFeatureState";
export { setTaskContext as bindTaskContext } from "./lib/taskContext";

export interface TasksRuntimeOptions {
  queries?: () => TaskRowQueriesPort;
}

export interface TasksRuntimeActivation {
  readonly id: "tasks";
  readonly name: "tasks";
  readonly service: TaskRowService;
  readonly controller: TaskRowService;
  getTaskLine(path: string, line: number): Promise<TaskLineResult>;
  toggleTaskRow(
    path: string,
    line: number,
    statusSequence?: string[],
    expectedLine?: string,
  ): Promise<string | null>;
  reset(): void;
  dispose(): void;
}

export interface TasksRuntimeDescriptor {
  readonly id: "tasks";
  readonly name: "tasks";
  activate(options?: TasksRuntimeOptions): TasksRuntimeActivation;
}

export function activateTasksRuntime(
  options?: TasksRuntimeOptions,
): TasksRuntimeActivation {
  const service = new TaskRowService(options?.queries);
  return {
    id: "tasks",
    name: "tasks",
    service,
    controller: service,
    getTaskLine: (path, line) => service.getTaskLine(path, line),
    toggleTaskRow: (path, line, statusSequence, expectedLine) =>
      service.toggleTaskRow(path, line, statusSequence, expectedLine),
    reset: () => service.reset(),
    dispose: () => service.dispose(),
  };
}

export const tasksRuntimeDescriptor: TasksRuntimeDescriptor = Object.freeze({
  id: "tasks",
  name: "tasks",
  activate: activateTasksRuntime,
});
