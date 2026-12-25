// Lazy UI entry for the drawing feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
export { DrawingView } from "./components/DrawingView";
export { drawingFileDrop } from "./lib/dropNote";
export { getDrawingSvgPreview } from "./lib/export";
export * from "./constants";
