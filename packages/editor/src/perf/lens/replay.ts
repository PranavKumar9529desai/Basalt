/**
 * Replay — record the transactions, then replay them into a bare editor.
 *
 * This is the bisect tool the plan called a "harness page", built without a
 * second toolchain: the artifact is a JSON/TS fixture that runs under vitest
 * against `@workspace/editor` only. If the bug survives the replay, it lives in
 * the pipeline; if it vanishes, it lives in app wiring.
 */
import {
  ChangeSet,
  Text,
  Transaction,
  type EditorState,
} from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { generateProfileDoc, type ContentProfile } from "../fixtures";
import { livePreviewField } from "../../preview/live-preview";
import { renderModeFacet, type RenderMode } from "../../preview/render-mode";

export interface ReplayWindow {
  from: number;
  to: number;
}

/** Where and how a keystroke was rendered. A replay without these three facts
 *  is not the same keystroke: a widget-adjacent caret in a small window is
 *  not a document-wide source-mode edit. */
export interface ReplayContext {
  caret: number;
  window: ReplayWindow;
  renderMode: RenderMode;
}

/** A large note is regenerated from the benchmark's seed instead of being
 *  carried verbatim in a generated test file. */
export interface ReplayDocSeed {
  profile: ContentProfile;
  sizeBytes: number;
  seed: number;
}

export interface ReplayStep extends ReplayContext {
  /** `ChangeSet.toJSON()` — position-independent, survives serialization. */
  changes: string;
  /** Verbatim document for small notes; absent when a seed is carried. */
  doc?: string;
  /** Deterministic fixture that regenerates the document for large notes. */
  seed?: ReplayDocSeed;
  /** Length after the step, so a replay can assert it applied every change
   *  (including deletions) without carrying a second copy of the document. */
  docAfterLength: number;
  /** Effects/types are not replayed; only doc changes are (that is what the
   *  decoration pipeline is a function of). */
  userEvent: string | null;
}

/** The identifying fields of a slow benchmark row that a replay needs. */
export interface ReplayRowSource extends ReplayContext {
  profile: ContentProfile;
  sizeBytes: number;
  seed: number;
  scenario?: string;
}

const MAX_STEPS = 120;
/** Upper bound for carrying a note verbatim; seeded rows skip this bound. */
const MAX_DOC_CHARS = 2 * 1024 * 1024;

let recording = false;
let fixtureSeed: ReplayDocSeed | null = null;
const steps: ReplayStep[] = [];

/** Bind the seeded fixture used by the current measurement window. Large-note
 *  replays then carry a seed instead of a megabyte of document text. */
export function setReplaySeed(seed: ReplayDocSeed | null): void {
  fixtureSeed = seed;
}

/** Read the three replay facts from a state at the moment of a keystroke. */
export function captureReplayContext(
  state: EditorState,
  caret: number,
): ReplayContext {
  const field = state.field(livePreviewField, false);
  return {
    caret,
    window: field
      ? { from: field.window.from, to: field.window.to }
      : {
          from: Math.max(0, caret - 2000),
          to: Math.min(state.doc.length, caret + 2000),
        },
    renderMode: state.facet(renderModeFacet),
  };
}

export function startReplay(): void {
  recording = true;
  steps.length = 0;
}

export function stopReplay(): void {
  recording = false;
}

export function noteTransaction(update: ViewUpdate): void {
  if (!recording || !update.docChanged) return;
  for (const tr of update.transactions) {
    if (!tr.docChanged) continue;
    if (steps.length >= MAX_STEPS) break;
    const before = tr.startState.doc;
    if (before.length > MAX_DOC_CHARS && !fixtureSeed) break;
    steps.push({
      changes: JSON.stringify(tr.changes.toJSON()),
      ...(fixtureSeed
        ? { seed: { ...fixtureSeed } }
        : { doc: before.toString() }),
      ...captureReplayContext(
        tr.startState,
        tr.startState.selection.main.anchor,
      ),
      docAfterLength: tr.newDoc.length,
      userEvent: tr.annotation(Transaction.userEvent) ?? null,
    });
  }
}

export function replaySteps(): readonly ReplayStep[] {
  return steps;
}

/** One representative keystroke for a benchmark row, expressed in the same
 *  metadata shape as a live recording. */
export function replayStepFromRow(row: ReplayRowSource): ReplayStep {
  const seed = { profile: row.profile, sizeBytes: row.sizeBytes, seed: row.seed };
  const doc = generateProfileDoc(row.profile, row.sizeBytes, row.seed);
  const deletion = row.scenario === "delete-burst";
  const insert = row.scenario === "newline-enter" ? "\n" : "x";
  const changes = deletion
    ? ChangeSet.of({ from: Math.max(0, row.caret - 1), to: row.caret }, doc.length)
    : ChangeSet.of({ from: row.caret, insert }, doc.length);
  return {
    changes: JSON.stringify(changes.toJSON()),
    seed,
    caret: row.caret,
    window: row.window,
    renderMode: row.renderMode,
    docAfterLength: doc.length + (deletion ? -1 : insert.length),
    userEvent: deletion ? "delete.backward" : "input.type",
  };
}

function stepDocument(
  step: ReplayStep,
  before: string | null = null,
): string | null {
  if (step.doc !== undefined) return step.doc;
  if (!step.seed) return null;
  if (before !== null) return before;
  return generateProfileDoc(
    step.seed.profile,
    step.seed.sizeBytes,
    step.seed.seed,
  );
}

/** Apply recorded doc changes to a state, ignoring anything that no longer
 *  matches (a replay is a forensics aid, not a transaction log). */
export function applyReplay(
  state: EditorState,
  recorded: readonly ReplayStep[],
): EditorState {
  let current = state;
  let before: string | null = null;
  for (const step of recorded) {
    const expected = stepDocument(step, before);
    if (expected === null || current.doc.toString() !== expected) break;
    const changes = ChangeSet.fromJSON(JSON.parse(step.changes) as unknown);
    current = current.update({
      changes,
      selection: {
        anchor: Math.min(step.caret, expected.length, changes.newLength),
      },
    }).state;
    before = changes.apply(Text.of([expected])).toString();
  }
  return current;
}

/** A runnable vitest file for the recorded window. */
export function formatReplayFixture(
  name: string,
  recorded: readonly ReplayStep[],
): string {
  const payload = JSON.stringify(recorded, null, 2);
  return `/**
 * Generated by EditorLens (\`dev:lens-replay\`). Replays one recorded window
 * against the editor pipeline with no app wiring, so the bug can be bisected:
 * survives here → pipeline; disappears here → app layer.
 */
import { describe, expect, it } from "vitest";
import { ChangeSet, Text, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { commonBlockWidgetExtensions } from "../../src/editor-groups";
import { generateProfileDoc } from "../../src/perf/fixtures";
import { rebuildStats, resetRebuildStats } from "../../src/perf/rebuild-stats";
import {
  livePreviewField,
  livePreviewPlugin,
  setPreviewWindow,
} from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { createEditorState } from "../_helpers/parse-markdown";

const STEPS = ${payload} as const;

function stepDocument(step: (typeof STEPS)[number], before: string | null = null): string | null {
  if (step.doc !== undefined) return step.doc;
  if (!step.seed) return null;
  if (before !== null) return before;
  return generateProfileDoc(step.seed.profile, step.seed.sizeBytes, step.seed.seed);
}

describe(${JSON.stringify(name)}, () => {
  it("replays the keystroke at its window without a document-wide walk", () => {
    const first = STEPS[0];
    if (!first) throw new Error("empty replay");
    const doc = stepDocument(first);
    if (doc === null) throw new Error("replay step has no document source");

    const state = createEditorState(doc, {
      selection: first.caret,
      extensions: [
        ...commonBlockWidgetExtensions({
          runQuery: async () => ({ columns: [], rows: [] }) as never,
          onOpenLink: () => {},
          runTasksQuery: async () => ({ rows: [] }) as never,
        }),
        renderModeFacet.of(first.renderMode),
        livePreviewPlugin,
      ],
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const view = new EditorView({ state, parent: host });
    try {
      view.dispatch({
        effects: setPreviewWindow.of({
          window: first.window,
          coverage: first.window,
          mode: "window",
        }),
      });
      // The case replays at the recorded caret, window and mode.
      expect(view.state.selection.main.anchor).toBe(first.caret);
      expect(view.state.field(livePreviewField).window).toEqual(first.window);
      expect(view.state.facet(renderModeFacet)).toBe(first.renderMode);

      resetRebuildStats();
      let before = doc;
      let appliedSteps = 0;
      for (const step of STEPS) {
        const expected = stepDocument(step, before);
        if (expected === null || view.state.doc.toString() !== expected) break;
        const changes = ChangeSet.fromJSON(JSON.parse(step.changes) as unknown);
        view.dispatch({
          changes,
          selection: {
            anchor: Math.min(step.caret, expected.length, changes.newLength),
          },
          annotations: step.userEvent
            ? Transaction.userEvent.of(step.userEvent)
            : [],
        });
        before = changes.apply(Text.of([expected])).toString();
        appliedSteps += 1;
      }

      const last = STEPS[STEPS.length - 1]!;
      expect(view.state.doc.length).toBe(last.docAfterLength);
      const windowBytes = Math.max(1, first.window.to - first.window.from);
      const bound = Math.max(1, appliedSteps);
      // Work is bounded by the decorated window per replayed keystroke, not by
      // the note: cumulative counters grow with the steps, so must the bound.
      expect(rebuildStats.nodesVisited).toBeLessThanOrEqual(
        (windowBytes * 2 + 400) * bound,
      );
      expect(rebuildStats.docBytesVisited).toBeLessThanOrEqual(
        (windowBytes * 4 + 4000) * bound,
      );
    } finally {
      view.destroy();
      host.remove();
    }
  });
});
`;
}

/** Turn one benchmark row into a runnable structural regression test. */
export function formatReplayFixtureFromRow(
  name: string,
  row: ReplayRowSource,
): string {
  return formatReplayFixture(name, [replayStepFromRow(row)]);
}
