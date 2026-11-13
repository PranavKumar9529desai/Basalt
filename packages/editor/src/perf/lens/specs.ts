/**
 * Per-spec rollup of the widget ledger.
 *
 * Lives in the package, not in the agent tool: the same reduction feeds the
 * panel, the markdown report and `lens_widgets`, so it must have one owner or
 * the three drift apart.
 */
import type { SpecSummary, WidgetEvent } from "./types";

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
  for (const row of rows.values()) {
    if (row.toDom > 0) {
      row.avgToDomMs = Math.round((row.toDomMs / row.toDom) * 1000) / 1000;
    }
  }
  return [...rows.values()].sort(
    (a, b) => b.constructs + b.toDom - (a.constructs + a.toDom),
  );
}
