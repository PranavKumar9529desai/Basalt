export { taskCommandDeclarations } from "./lib/commands";
export { setTaskContext } from "./lib/taskContext";
export {  toggleTaskRow, editTaskRow } from "./lib/rowActions";
// CreateTaskModal is lazy-imported by Overlays from the component path
// directly — re-exporting it here would pin it (and its CodeMirror EditorView)
// into this entry-resident barrel.
export { useTaskModalStore } from "./store";

