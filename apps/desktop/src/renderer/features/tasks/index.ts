// NOTE: task commands (./lib/commands) deliberately do NOT self-register on
// barrel import — the module carries the CodeMirror editor graph
// (@workspace/editor) and must stay off the boot critical path. Shell.tsx
// imports it dynamically in the post-paint idle window (same rationale as
// shared/editorCommands). setTaskContext lives in ./lib/taskContext and IS
// boot-safe (Shell calls it synchronously).
export { setTaskContext } from "./lib/taskContext";
export { toggleTaskRow, editTaskRow, getTaskLine } from "./lib/rowActions";
// CreateTaskModal is lazy-imported by Overlays from the component path
// directly — re-exporting it here would pin it (and its CodeMirror EditorView)
// into this entry-resident barrel.
export { useTaskModalStore } from "./store";
export type { TaskEditTarget, TaskLineResult } from "./types";
