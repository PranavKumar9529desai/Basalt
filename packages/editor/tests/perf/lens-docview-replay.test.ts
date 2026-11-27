/**
 * docView + replay — the two forensics surfaces.
 *
 * docView: what CM actually rendered (tile tree), read-only.
 * replay: recorded transactions replayed into a bare state, which is how a
 * "can't reproduce" bug gets bisected into pipeline vs app wiring.
 */
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ChangeSet,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { lens } from "../../src/perf/lens";
import {
  replayStepFromRow,
  type ReplayStep,
} from "../../src/perf/lens/replay";
import { generateProfileDoc } from "../../src/perf/fixtures";
import { createEditorState } from "../_helpers/parse-markdown";
import { LENS_TABLE_DOC, mountLensView } from "../_helpers/lens-view";
import { setPreviewWindow } from "../../src/preview/live-preview";

// Generated fixtures import relative to tests/perf; running them from that
// directory keeps those imports resolvable.
const generatedFixtureDir = dirname(fileURLToPath(import.meta.url));

/** Execute a generated fixture as a real module. Only the test registration
 *  wrappers are swapped for immediate calls: every dispatch and assertion in
 *  the generated body runs unchanged against the real editor pipeline. */
async function runGeneratedFixture(
  name: string,
  source: string,
): Promise<readonly number[]> {
  const header = 'import { describe, expect, it } from "vitest";';
  if (!source.includes(header)) throw new Error("generated fixture header changed");
  const runnable = source.replace(
    header,
    [
      'import { expect } from "vitest";',
      "const describe = (_name: string, fn: () => void) => fn();",
      "const it = (_name: string, fn: () => void) => fn();",
    ].join("\n"),
  );
  const file = join(
    generatedFixtureDir,
    `replay-${name}-${process.pid}.fixture.ts`,
  );
  writeFileSync(file, runnable);

  const dispatchedAnchors: number[] = [];
  const originalDispatch = EditorView.prototype.dispatch;
  EditorView.prototype.dispatch = function captureDispatch(
    this: EditorView,
    ...specs: TransactionSpec[]
  ) {
    for (const spec of specs) {
      const selection = spec.selection;
      if (
        selection &&
        !Array.isArray(selection) &&
        typeof selection === "object" &&
        "anchor" in selection
      ) {
        dispatchedAnchors.push(selection.anchor as number);
      }
    }
    return originalDispatch.apply(this, specs);
  };
  try {
    await import(`${file}?run=${Date.now()}`);
  } finally {
    EditorView.prototype.dispatch = originalDispatch;
    rmSync(file, { force: true });
  }
  return dispatchedAnchors;
}

/** A two-keystroke seeded recording: the second step's before-document is the
 *  first step's after-document, not a fresh regeneration of the seed. */
function seededPair() {
  const seed = {
    profile: "heavy-mixed" as const,
    sizeBytes: 20 * 1024,
    seed: 0x1234abcd,
  };
  const window = { from: 0, to: 1200 };
  const caret = 320;
  const initial = generateProfileDoc(seed.profile, seed.sizeBytes, seed.seed);
  const first = replayStepFromRow({
    ...seed,
    scenario: "widget-adjacent",
    caret,
    window,
    renderMode: "live",
  });
  const afterFirst = ChangeSet.fromJSON(JSON.parse(first.changes) as unknown)
    .apply(createEditorState(initial).doc)
    .toString();
  const secondChanges = ChangeSet.of({ from: caret, insert: "y" }, afterFirst.length);
  const second: ReplayStep = {
    changes: JSON.stringify(secondChanges.toJSON()),
    seed: { ...seed },
    caret,
    window,
    renderMode: "live",
    docAfterLength: afterFirst.length + 1,
    userEvent: "input.type",
  };
  return { initial, first, second, afterFirst, secondChanges };
}

describe("docView snapshot", () => {
  it("reads the rendered tile tree without mutating it", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      const before = view.contentDOM.childNodes.length;
      const { nodes, truncated } = lens.docView(view);
      expect(nodes.length).toBeGreaterThan(0);
      expect(truncated).toBe(false);
      expect(nodes.some((node) => node.kind.length > 0)).toBe(true);
      // Read-only: the editor's own DOM must be untouched.
      expect(view.contentDOM.childNodes.length).toBe(before);
    } finally {
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("measuring rects never throws when layout is unavailable (jsdom)", () => {
    const { view, host } = mountLensView();
    try {
      expect(Array.isArray(lens.overlayRects(view))).toBe(true);
    } finally {
      view.destroy();
      host.remove();
    }
  });
});

describe("replay", () => {
  it("records real transactions and replays them to the same document", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();

      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "!" } });
      view.dispatch({ changes: { from: 0, insert: "# " } });

      const steps = lens.replay.steps();
      expect(steps.length).toBe(2);

      const replayed = lens.replay.apply(createEditorState(steps[0].doc), steps);
      expect(replayed.doc.toString()).toBe(view.state.doc.toString());
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("records deletions so the replay asserts the shrunk length", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      view.dispatch({ changes: { from: 0, to: 5 } });

      const steps = lens.replay.steps();
      expect(steps).toHaveLength(1);
      expect(steps[0].docAfterLength).toBe(view.state.doc.length);
      const replayed = lens.replay.apply(createEditorState(steps[0].doc), steps);
      expect(replayed.doc.length).toBe(view.state.doc.length);
      expect(replayed.selection.main.anchor).toBe(view.state.doc.length);
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("records caret, preview window and render mode with each change", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      const window = { from: 0, to: 12 };
      view.dispatch({
        effects: setPreviewWindow.of({ window, coverage: window, mode: "window" }),
      });
      view.dispatch({ selection: { anchor: 5 } });
      view.dispatch({ changes: { from: 5, insert: "!" } });

      const [step] = lens.replay.steps();
      expect(step.caret).toBe(5);
      expect(step.window).toEqual(window);
      expect(step.renderMode).toBe("live");
      // The metadata survives the JSON envelope written into a generated test.
      expect(JSON.parse(JSON.stringify(step)) as ReplayStep).toEqual(step);
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("keeps the recorded caret when the edit lands before it", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      const caret = LENS_TABLE_DOC.indexOf("tail");
      view.dispatch({ selection: { anchor: caret } });
      view.dispatch({ changes: { from: 0, insert: "# " } });

      const [step] = lens.replay.steps();
      expect(step.caret).toBe(caret);
      const replayed = lens.replay.apply(createEditorState(step.doc), [step]);
      expect(replayed.doc.toString()).toBe(view.state.doc.toString());
      expect(replayed.selection.main.anchor).toBe(caret);
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("replays a seeded large-note row without carrying its document", () => {
    const row = {
      profile: "heavy-mixed" as const,
      sizeBytes: 20 * 1024,
      seed: 0x1234abcd,
      scenario: "widget-adjacent",
      caret: 320,
      window: { from: 0, to: 1200 },
      renderMode: "live" as const,
    };
    const step = replayStepFromRow(row);
    expect(step.doc).toBeUndefined();
    expect(step.seed).toEqual({
      profile: row.profile,
      sizeBytes: row.sizeBytes,
      seed: row.seed,
    });
    expect(step.caret).toBe(row.caret);
    expect(step.window).toEqual(row.window);
    expect(step.renderMode).toBe(row.renderMode);

    const roundTripped = JSON.parse(JSON.stringify(step)) as ReplayStep;
    expect(roundTripped).toEqual(step);
    const replayed = lens.replay.apply(
      createEditorState(generateProfileDoc(row.profile, row.sizeBytes, row.seed)),
      [roundTripped],
    );
    expect(replayed.doc.length).toBe(step.docAfterLength);
    expect(replayed.selection.main.anchor).toBeGreaterThanOrEqual(row.caret);
  });

  it("emits a runnable fixture that asserts the structural window invariant", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "!" } });
      const source = lens.replay.fixture("synthetic", lens.replay.steps());
      expect(source).toContain("ChangeSet.fromJSON");
      expect(source).toContain('describe("synthetic"');
      expect(source).toContain("rebuildStats.nodesVisited");
      expect(source).toContain("rebuildStats.docBytesVisited");
      expect(source).toContain("setPreviewWindow");
      expect(source).toContain("renderModeFacet");
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("replays two seeded steps against the accumulated document", () => {
    const { initial, first, second, afterFirst, secondChanges } = seededPair();
    const replayed = lens.replay.apply(createEditorState(initial), [first, second]);
    expect(replayed.doc.toString()).toBe(
      secondChanges.apply(createEditorState(afterFirst).doc).toString(),
    );
  });

  it("runs a generated deletion fixture with the caret inside the shrunk document", async () => {
    const doc = "# heading\n\nbody tail";
    const caret = doc.length;
    const step: ReplayStep = {
      changes: JSON.stringify(
        ChangeSet.of({ from: caret - 5, to: caret }, doc.length).toJSON(),
      ),
      doc,
      caret,
      window: { from: 0, to: doc.length },
      renderMode: "live",
      docAfterLength: caret - 5,
      userEvent: "delete.backward",
    };

    const source = lens.replay.fixture("generated deletion", [step]);
    const anchors = await runGeneratedFixture("deletion", source);
    expect(anchors).toEqual([step.docAfterLength]);

    const replayed = lens.replay.apply(createEditorState(doc), [step]);
    expect(replayed.doc.length).toBe(step.docAfterLength);
    expect(replayed.selection.main.anchor).toBe(step.docAfterLength);
  });

  it("scales the generated window-work bound to the replayed keystrokes", () => {
    const { first, second } = seededPair();
    const one = lens.replay.fixture("one", [first]);
    const two = lens.replay.fixture("two", [first, second]);
    for (const source of [one, two]) {
      expect(source).toContain("let appliedSteps = 0");
      expect(source).toContain("appliedSteps += 1");
      expect(source).toContain("const bound = Math.max(1, appliedSteps)");
      expect(source).toContain("(windowBytes * 2 + 400) * bound");
      expect(source).toContain("(windowBytes * 4 + 4000) * bound");
    }
    expect((two.match(/"changes":/g) ?? []).length).toBe(2);
  });

  it("starts empty each time recording restarts", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "!" } });
      expect(lens.replay.steps().length).toBe(1);
      lens.replay.start();
      expect(lens.replay.steps().length).toBe(0);
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });
});
