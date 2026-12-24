/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface TasksRuntimeActivation {
  readonly id: "tasks";
  dispose(): void;
}

export interface TasksRuntimeDescriptor {
  readonly id: "tasks";
  activate(): TasksRuntimeActivation;
}

export function activateTasksRuntime(): TasksRuntimeActivation {
  return {
    id: "tasks",
    dispose() {},
  };
}

export const tasksRuntimeDescriptor: TasksRuntimeDescriptor = {
  id: "tasks",
  activate: activateTasksRuntime,
};
