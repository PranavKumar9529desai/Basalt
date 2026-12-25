// Lazy UI entry for the folder-view feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
import { lazy } from "react";

export const FolderView = lazy(() =>
  import("./components/FolderView").then((m) => ({ default: m.FolderView })),
);
