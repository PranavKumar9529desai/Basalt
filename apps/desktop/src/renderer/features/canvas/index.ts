// Lazy UI entry for the canvas feature. Runtime API lives only in `./runtime`.
export { canvasCommandDeclarations, getActiveCanvas } from "./lib/commands";
export { classifyFileType } from "./lib/fileType";
export { createNativeCanvasView } from "./view";
export { canvasFileDropAt } from "./lib/canvasDrop";
