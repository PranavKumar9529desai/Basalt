/**
 * Live Preview — DEV-only walk benchmark logging.
 */
import type { EditorState } from "@codemirror/state";
import { editorBenchmarkState } from "../../perf/benchmarkState";
import { renderModeFacet } from "../render-mode";

/**
 * DEV-only timing log for `buildPreviewState` (gated on the benchmark debug
 * flag); no-op in production builds.
 */
export function logWalkBenchmark(
  state: EditorState,
  doc: EditorState["doc"],
  t0: number,
): void {
  if (import.meta.env.DEV && editorBenchmarkState.debug) {
    const elapsed = performance.now() - t0;
    console.log(
      `[live-preview] walk docLen=${doc.length} mode=${state.facet(renderModeFacet)} elapsed=${elapsed.toFixed(1)}ms`,
    );
  }
}
