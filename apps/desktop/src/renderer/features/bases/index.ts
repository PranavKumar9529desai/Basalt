// Lazy UI entry for the bases feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
import { lazy } from "react";

export const BasesView = lazy(() =>
  import("./components/BasesView").then((m) => ({ default: m.BasesView })),
);
export { basesCommandDeclarations, setBaseOpener } from "./lib/commands";
