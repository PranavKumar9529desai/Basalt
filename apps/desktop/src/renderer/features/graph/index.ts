// Leaf UI lives here; the renderer is the `@workspace/graph` package and the
// force-layout compute is `crates/basalt-graph` (wasm). This is the only legal
// import surface for other layers (see AGENTS.md).
import { lazy } from "react";

export const Graph = lazy(() =>
  import("./components/Graph").then((m) => ({ default: m.Graph })),
);
export {
  createGraphLeafStore,
  GraphLeafContext,
  useGraphLeafStore,
} from "./store/graphLeafStore";
export { graphLeafRegistry } from "./lib/graphLeafRegistry";
export { graphBenchHandle } from "./lib/benchState";
export type { GraphBenchHandle } from "./lib/benchState";
