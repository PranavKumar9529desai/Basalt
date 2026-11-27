/**
 * EditorLens — structural introspection for the CodeMirror editor.
 *
 * Dev/bench-only. It attaches with public seams (`appendConfig` +
 * `updateListener`), never patches a CM method or a prototype, and every
 * collector short-circuits on one boolean so an unattached lens costs a
 * comparison per widget event.
 *
 * One view at a time by design: a lens snapshot describes the editor being
 * debugged, and aggregating two views would make "which frame" ambiguous.
 */
import { Compartment, StateEffect } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import {
  cumulativeTotals,
  flushFrame,
  frames,
  noteViewUpdate,
  startFrames,
  stopFrames,
} from "./frame";
import {
  clearWidgetEvents,
  setLedgerEnabled,
  widgetEvents,
} from "./ledger";
import {
  measureSites,
  resetMeasureSites,
  setMeasuresEnabled,
} from "./measures";
import { phaseSpans, resetSpans, setSpansEnabled } from "./spans";
import { inspectInternals, resetInternals } from "./internals";
import { summarizeSpecs } from "./specs";
import { evaluate, LOOP_WARNING } from "./sentinel";
import { docViewSnapshot, overlayRects } from "./docview";
import {
  applyReplay,
  formatReplayFixture,
  formatReplayFixtureFromRow,
  noteTransaction,
  replaySteps,
  setReplaySeed,
  startReplay,
  stopReplay,
} from "./replay";
import { formatLensReport } from "./report";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
  widgetEqHitRate,
} from "../rebuild-stats";
import { livePreviewField } from "../../preview/live-preview";
import type { LensRebuild, LensSnapshot } from "./types";

interface Session {
  view: EditorView;
  compartment: Compartment;
  warnings: string[];
  restoreWarn: () => void;
}

let session: Session | null = null;

function onUpdate(update: ViewUpdate): void {
  noteViewUpdate(update);
  noteTransaction(update);
}

function totals() {
  const frameList = frames();
  const events = widgetEvents();
  const { updates, measureUpdates, transactions, docChanges } =
    cumulativeTotals();
  const out = {
    frames: frameList.length,
    updates,
    measureUpdates,
    transactions,
    docChanges,
    constructs: 0,
    toDom: 0,
    domUpdates: 0,
    destroys: 0,
    eqHits: 0,
    eqMisses: 0,
  };
  for (const event of events) {
    if (event.kind === "construct") out.constructs += 1;
    else if (event.kind === "toDom") out.toDom += 1;
    else if (event.kind === "updateDOM") out.domUpdates += 1;
    else if (event.kind === "destroy") out.destroys += 1;
    else if (event.kind === "eqHit") out.eqHits += 1;
    else out.eqMisses += 1;
  }
  return out;
}

/** The window the preview actually decorated, and the widgets in it. Read from
 *  the live field: a stale or document-wide field cannot give a fair baseline
 *  for the work counters. */
function decoratedWindow(view: EditorView) {
  const field = view.state.field(livePreviewField, false);
  let renderedWidgets = 0;
  if (field) {
    field.decorations.between(
      field.window.from,
      field.window.to,
      (_from, _to, deco) => {
        if ((deco.spec as { widget?: unknown }).widget) renderedWidgets += 1;
      },
    );
  }
  return {
    windowBytes: Math.max(
      1,
      field ? field.window.to - field.window.from : view.state.doc.length,
    ),
    docBytes: view.state.doc.length,
    renderedWidgets,
  };
}

function snapshot(view?: EditorView): LensSnapshot {
  const activeView = view ?? session?.view ?? null;
  const internals = activeView ? inspectInternals(activeView) : null;
  const rebuild: LensRebuild = {
    builds: rebuildStats.builds,
    nodesVisited: rebuildStats.nodesVisited,
    docBytesVisited: rebuildStats.docBytesVisited,
    ranges: rebuildStats.ranges,
    widgetRanges: rebuildStats.widgetRanges,
    domReuse: widgetDomReuse(),
    eqHitRate: widgetEqHitRate(),
  };
  return {
    attached: session !== null,
    totals: totals(),
    frames: frames(),
    widgetEvents: widgetEvents(),
    measures: measureSites(),
    specSummary: summarizeSpecs(widgetEvents()),
    rebuild,
    phaseSpans: phaseSpans(),
    internals: internals?.internals ?? null,
    flags: [
      ...evaluate({
        frames: frames(),
        events: widgetEvents(),
        warnings: session?.warnings ?? [],
        rebuild,
        ...(activeView ? decoratedWindow(activeView) : {}),
      }),
      ...(internals?.flags ?? []),
    ],
  };
}

function attach(view: EditorView): void {
  if (session?.view === view) return;
  detach();

  const compartment = new Compartment();
  const warnings: string[] = [];
  const originalWarn = console.warn;
  // CM reports a non-converging measure loop through console.warn, and
  // production bench builds drop console entirely — so this capture is the
  // only way that signal survives where the numbers matter.
  console.warn = (...args: unknown[]) => {
    const message = args.map(String).join(" ");
    if (LOOP_WARNING.test(message)) {
      warnings.push(message);
      if (warnings.length > 20) warnings.shift();
    }
    originalWarn.apply(console, args);
  };

  try {
    view.dispatch({
      effects: StateEffect.appendConfig.of(
        compartment.of(EditorView.updateListener.of(onUpdate)),
      ),
    });
  } catch (err) {
    // A failed attach must not leave the console wrapped.
    console.warn = originalWarn;
    throw err;
  }

  startFrames();
  setLedgerEnabled(true);
  setMeasuresEnabled(true);
  setSpansEnabled(true);
  resetMeasureSites();
  resetInternals();
  resetRebuildStats();
  clearWidgetEvents();
  session = {
    view,
    compartment,
    warnings,
    restoreWarn: () => {
      console.warn = originalWarn;
    },
  };
}

function detach(): void {
  if (!session) return;
  const current = session;
  session = null;
  stopFrames();
  setLedgerEnabled(false);
  setMeasuresEnabled(false);
  setSpansEnabled(false);
  current.restoreWarn();
  try {
    current.view.dispatch({
      effects: current.compartment.reconfigure([]),
    });
  } catch {
    // The view may already be destroyed (tab closed while attached).
  }
}

function toggle(view: EditorView): boolean {
  if (session?.view === view) {
    detach();
    return false;
  }
  attach(view);
  return true;
}

/** Clear the measurement window without detaching (arm, reproduce, reset). */
function reset(): void {
  clearWidgetEvents();
  resetMeasureSites();
  resetSpans();
  resetInternals();
  resetRebuildStats();
  if (session) {
    stopFrames();
    startFrames();
  }
}

function flush(): void {
  flushFrame();
}

function isAttached(): boolean {
  return session !== null;
}

/** The view the recorder is attached to (null when detached). The panel must
 *  read THIS view, never the active pane: switching tabs would otherwise mix
 *  one editor's counters with another's docView. */
function attachedView(): EditorView | null {
  return session?.view ?? null;
}

function formatReport(view?: EditorView): string {
  const activeView = view ?? session?.view ?? null;
  return formatLensReport(
    snapshot(activeView ?? undefined),
    activeView ? docViewSnapshot(activeView).nodes : undefined,
  );
}

const replay = {
  start: startReplay,
  stop: stopReplay,
  steps: replaySteps,
  apply: applyReplay,
  fixture: formatReplayFixture,
  fixtureFromRow: formatReplayFixtureFromRow,
  setSeed: setReplaySeed,
};

/** One surface: the whole tool is `lens.*`, so a caller never reaches into a
 *  collector module and the subpath stays a single documented entry point. */
export const lens = {
  attach,
  detach,
  toggle,
  reset,
  flush,
  isAttached,
  view: attachedView,
  snapshot,
  formatReport,
  docView,
  overlayRects,
  replay,
  /** Per-spec ledger rollup — the one reduction the panel, report and tools share. */
  specSummary: () => summarizeSpecs(widgetEvents()),
};

function docView(view: EditorView) {
  return docViewSnapshot(view);
}

export { phaseSpanLabel } from "./report";

export type {
  LensSnapshot,
  FrameRecord,
  WidgetEvent,
  SpecSummary,
  LensRebuild,
  LensPhase,
  LensPhaseSpan,
} from "./types";
export type { DocViewNode, OverlayRect } from "./docview";
export type {
  ReplayStep,
  ReplayContext,
  ReplayRowSource,
  ReplayWindow,
  ReplayDocSeed,
} from "./replay";
