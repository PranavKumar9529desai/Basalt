/**
 * Per-spec rollup of the widget ledger.
 *
 * Lives in the package, not in the agent tool: the same reduction feeds the
 * panel, the markdown report and `lens_widgets`, so it must have one owner or
 * the three drift apart.
 */
import type { SpecSummary, WidgetEvent } from "./types";

/** Finalize every row's mean once, so every owner of a reduction agrees. */
function finish(rows: Map<string, SpecSummary>): SpecSummary[] {
  for (const row of rows.values()) {
    if (row.toDom > 0) {
      row.avgToDomMs = Math.round((row.toDomMs / row.toDom) * 1000) / 1000;
    }
  }
  return [...rows.values()].sort(
    (a, b) => b.constructs + b.toDom - (a.constructs + a.toDom),
  );
}

export function summarizeSpecs(events: readonly WidgetEvent[]): SpecSummary[] {
  const rows = new Map<string, SpecSummary>();
  for (const event of events) {
    let row = rows.get(event.specId);
    if (!row) {
      row = {
        specId: event.specId,
        constructs: 0,
        toDom: 0,
        domUpdates: 0,
        destroys: 0,
        eqHits: 0,
        eqMisses: 0,
        domBalance: 0,
        toDomMs: 0,
        updateDomMs: 0,
        destroyMs: 0,
        avgToDomMs: 0,
      };
      rows.set(event.specId, row);
    }
    if (event.kind === "construct") row.constructs += 1;
    else if (event.kind === "toDom") {
      row.toDom += 1;
      row.domBalance += 1;
      row.toDomMs += event.ms;
    } else if (event.kind === "updateDOM") {
      row.domUpdates += 1;
      row.updateDomMs += event.ms;
    } else if (event.kind === "destroy") {
      row.destroys += 1;
      row.domBalance -= 1;
      row.destroyMs += event.ms;
    } else if (event.kind === "eqHit") row.eqHits += 1;
    else row.eqMisses += 1;
  }
  return finish(rows);
}

/**
 * Combine independent per-row reductions into one rollup. The benchmark harness
 * owns this rather than the interactive ledger: summing here cannot overwrite
 * an earlier measurement row when a later scenario clears the ledger.
 */
export function mergeSpecSummaries(
  groups: readonly (readonly SpecSummary[])[],
): SpecSummary[] {
  const rows = new Map<string, SpecSummary>();
  for (const group of groups) {
    for (const spec of group) {
      let row = rows.get(spec.specId);
      if (!row) {
        row = { ...spec };
        rows.set(spec.specId, row);
        continue;
      }
      row.constructs += spec.constructs;
      row.toDom += spec.toDom;
      row.domUpdates += spec.domUpdates;
      row.destroys += spec.destroys;
      row.eqHits += spec.eqHits;
      row.eqMisses += spec.eqMisses;
      row.domBalance += spec.domBalance;
      row.toDomMs += spec.toDomMs;
      row.updateDomMs += spec.updateDomMs;
      row.destroyMs += spec.destroyMs;
    }
  }
  return finish(rows);
}
