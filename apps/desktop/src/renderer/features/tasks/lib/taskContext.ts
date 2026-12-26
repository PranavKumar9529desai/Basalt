/**
 * Shell-injected "active note path" context for task commands.
 *
 * Split out of lib/commands.ts: Shell needs `setTaskContext` synchronously at
 * boot, but lib/commands.ts carries the CodeMirror editor graph
 * (@workspace/editor + @codemirror/language) that must stay off the boot
 * critical path. Nothing here touches CM.
 */

import {
  DEFAULT_TASK_CONTEXT,
  getTasksFeatureState,
  type TaskContext,
} from "./tasksFeatureState";

export type { TaskContext } from "./tasksFeatureState";

export function setTaskContext(next: TaskContext): void {
  getTasksFeatureState()?.setContext(next);
}

export function getTaskContext(): TaskContext {
  return getTasksFeatureState()?.getContext() ?? DEFAULT_TASK_CONTEXT;
}
