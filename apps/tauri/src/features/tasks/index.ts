import "./lib/commands";

export { registerTaskCommands, setTaskContext } from "./lib/commands";
export { toggleTaskRow, editTaskRow } from "./lib/rowActions";
export { CreateTaskModal } from "./components/create-task-modal";
export { useTaskModalStore } from "./store";
export type { TaskEditTarget } from "./types";

/**
 * Task feature barrel — the ONLY import surface for other layers.
 */
export { useTaskActions } from "./hooks/useTaskActions";
export type { TaskLineResult } from "./types";
