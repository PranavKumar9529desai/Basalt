// Lazy UI entry for the canvas feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
export { canvasCommandDeclarations, getActiveCanvas } from "./lib/commands";
export { classifyFileType } from "./lib/nodeKinds";
export { CanvasView } from "./components/CanvasView";
export { canvasFileDropAt } from "./lib/canvasDrop";
