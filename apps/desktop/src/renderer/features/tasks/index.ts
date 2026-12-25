// Lazy UI entry for the tasks feature.
export { taskCommandDeclarations } from "./lib/commands";
export { setTaskContext, type TaskContext } from "./lib/taskContext";
export { toggleTaskRow, editTaskRow, getTaskLine } from "./lib/rowActions";
export { useTaskModalStore } from "./store";
export { mountCreateTaskModal, type CreateTaskModalOptions } from "./components/create-task-modal/CreateTaskModal.native";
