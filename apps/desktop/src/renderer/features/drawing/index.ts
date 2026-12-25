// Lazy UI entry for the drawing feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
import { lazy } from "react";

export const DrawingView = lazy(() =>
  import("./components/DrawingView").then((m) => ({
    default: m.DrawingView,
  })),
);
export { drawingFileDrop } from "./lib/dropNote";
export { getDrawingSvgPreview } from "./lib/export";
export * from "./constants";
