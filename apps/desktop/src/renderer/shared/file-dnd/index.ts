/** fileDnd — cross-feature file-tree drag-and-drop (editor + canvas). */
export {
  createFileDragService,
  FileDragService,
  type FileDragServiceOptions,
} from "./fileDragService";
export { useFileDrag } from "./useFileDrag";
export { FileDragGhost } from "./FileDragGhost";

export { resetFileDnDStateForTests } from "./state";
