/**
 * Shell-injected "active note path" context for task commands.
 *
 * Split out of lib/commands.ts: Shell needs `setTaskContext` synchronously at
 * boot, but lib/commands.ts carries the CodeMirror editor graph
 * (@workspace/editor + @codemirror/language) that must stay off the boot
 * critical path. Nothing here touches CM.
 */

import type { TaskRowQueriesPort } from "./taskRowService";

export interface TaskContext {
  getActivePath: () => string | null;
  getQueries?: () => TaskRowQueriesPort;
}

const DEFAULT_TASK_CONTEXT: TaskContext = { getActivePath: () => null };

let taskContext: TaskContext = DEFAULT_TASK_CONTEXT;

export function setTaskContext(next: TaskContext): void {
  taskContext = next;
}

export function getTaskContext(): TaskContext {
  return taskContext;
}
