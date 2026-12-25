/** fileDnd — host-owned cross-feature file-tree drag-and-drop. */
export {
  createFileDragService,
  FileDragService,
  type FileDragServiceOptions,
} from "./fileDragService";
export { useFileDrag } from "./useFileDrag";
export { FileDragGhost, type FileDragGhostProps } from "./FileDragGhost";
export { DRAG_THRESHOLD_PX, swallowClickAfterDrag } from "./state";
