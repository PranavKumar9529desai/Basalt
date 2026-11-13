/**
 * docView + replay — the two forensics surfaces.
 *
 * docView: what CM actually rendered (tile tree), read-only.
 * replay: recorded transactions replayed into a bare state, which is how a
 * "can't reproduce" bug gets bisected into pipeline vs app wiring.
 */
import { describe, expect, it } from "vitest";
import { lens } from "../../src/perf/lens";
import { createEditorState } from "../_helpers/parse-markdown";
import { LENS_TABLE_DOC, mountLensView } from "../_helpers/lens-view";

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
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
  });

  it("emits a runnable fixture referencing ChangeSet.fromJSON", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.replay.start();
      view.dispatch({ changes: { from: LENS_TABLE_DOC.length, insert: "!" } });
      const source = lens.replay.fixture("synthetic", lens.replay.steps(), "extensions: []");
      expect(source).toContain("ChangeSet.fromJSON");
      expect(source).toContain('describe("synthetic"');
      expect(source).toContain("replays without changing the document history");
    } finally {
      lens.replay.stop();
      lens.detach();
      view.destroy();
      host.remove();
    }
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
