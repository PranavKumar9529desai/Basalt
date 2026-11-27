/**
 * One spec row with a known wall time, shared by the Lens report and spec-timing
 * suites. Keeping one fixture stops the two suites from drifting on the row shape.
 */
import type { SpecSummary } from "../../src/perf/lens/types";

export function specRow(specId: string, toDomMs: number): SpecSummary {
  return {
    specId,
    constructs: 1,
    toDom: 1,
    domUpdates: 0,
    destroys: 0,
    eqHits: 0,
    eqMisses: 0,
    domBalance: 1,
    toDomMs,
    updateDomMs: 0,
    destroyMs: 0,
    avgToDomMs: toDomMs,
  };
}
