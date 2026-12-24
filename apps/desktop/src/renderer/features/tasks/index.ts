// Lazy UI entry for the tasks feature.
export { taskCommandDeclarations } from "./lib/commands";

// TEMPORARY (until T14): pre-existing task context, row-action facade, and
// modal store compatibility exports. Runtime API lives only in `./runtime`.
export { setTaskContext } from "./lib/taskContext";
export { toggleTaskRow, editTaskRow } from "./lib/rowActions";
// CreateTaskModal is lazy-imported by Overlays from the component path
// directly — re-exporting it here would pin it (and its CodeMirror EditorView)
// into this entry-resident barrel.
export { useTaskModalStore } from "./store";
