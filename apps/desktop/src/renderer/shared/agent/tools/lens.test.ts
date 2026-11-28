/**
 * `lens_state` / `lens_widgets` output contract.
 *
 * These are the only editor tools an agent can call, so the failure that matters
 * is a *silent* one: an empty list read as "no widget activity" when the
 * recorder was simply never armed, or a truncated list that claims completeness.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { lensWidgets, lensState } from "./lens";
import { lens } from "@workspace/editor/lens";
import { generateShapedDoc } from "@workspace/editor/layout-probe";
import {
  livePreviewPlugin,
  setPreviewWindow,
} from "@workspace/editor/live-preview";
import {
  rebuildStats,
  resetRebuildStats,
} from "@workspace/editor/rebuild-stats";

vi.mock("../../actions/activeEditor", () => ({
  resolveActiveController: vi.fn(() => null),
}));

interface ToolPayload {
  attached: boolean;
  hint?: string;
  totals?: unknown;
  rebuild?: {
    builds: number;
    nodesVisited: number;
    docBytesVisited: number;
    ranges: number;
    widgetRanges: number;
    domReuse: number | null;
    eqHitRate: number | null;
  };
  perKeystroke?: {
    keystrokes: number;
    buildsPerKey: number;
    rangesPerKey: number;
    docBytesPerKey: number;
  };
  specs?: { total: number; truncated: boolean; items: unknown[] };
  recentEvents?: { total: number; truncated: boolean };
  flags?: string[];
  phaseSpans?: readonly {
    phase: string;
    label: string;
    frame: number;
    ms: number;
    site?: string;
    count?: number;
  }[];
}

const teardown: (() => void)[] = [];

afterEach(() => {
  lens.detach();
  resetRebuildStats();
  for (const fn of teardown.splice(0)) fn();
});

describe("lens agent tools", () => {
  it("says recording is off instead of presenting empty data as a result", () => {
    lens.detach();
    const payload = lensState() as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
    // No view at all is a different fact from "view open, recorder off".
    expect(payload.specs).toBeUndefined();
  });

  it("lens_widgets reports attachment state on both paths", () => {
    lens.detach();
    const payload = lensWidgets({}) as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
  });

  it("clamps requested rows structurally instead of silently", () => {
    lens.detach();
    const payload = lensWidgets({ limit: 0 }) as ToolPayload;
    if (payload.specs) {
      expect(payload.specs.items).toHaveLength(0);
      expect(payload.specs.truncated).toBe(payload.specs.total > 0);
    }
  });

  it("reports the bounded rebuild signature beside the totals", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: "intro text" }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);

    rebuildStats.builds = 4;
    rebuildStats.nodesVisited = 120;
    rebuildStats.docBytesVisited = 4096;
    rebuildStats.ranges = 30;
    rebuildStats.widgetRanges = 6;
    rebuildStats.widgets = 8;
    rebuildStats.toDom = 2;
    rebuildStats.eqHits = 9;
    rebuildStats.eqMisses = 1;

    const payload = lensState() as ToolPayload;
    expect(payload.attached).toBe(true);
    expect(payload.totals).toBeDefined();
    expect(payload.rebuild).toEqual({
      builds: 4,
      nodesVisited: 120,
      docBytesVisited: 4096,
      ranges: 30,
      widgetRanges: 6,
      domReuse: 0.75,
      eqHitRate: 0.9,
    });
    expect(Object.keys(payload.rebuild ?? {})).toHaveLength(7);
    // Counters exist, but no keystroke was observed: a zero denominator stays
    // zero instead of presenting the raw totals as a per-key result.
    expect(payload.perKeystroke).toEqual({
      keystrokes: 0,
      buildsPerKey: 0,
      rangesPerKey: 0,
      docBytesPerKey: 0,
    });
  });

  it("lens_state divides rebuild work by the keystrokes Lens observed", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const doc = "intro text";
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [livePreviewPlugin] }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);
    view.dispatch({ changes: { from: doc.length, insert: "x" } });
    view.dispatch({ changes: { from: 0, insert: "y" } });

    rebuildStats.builds = 4;
    rebuildStats.ranges = 30;
    rebuildStats.docBytesVisited = 4096;

    const payload = lensState() as ToolPayload;
    expect(payload.totals).toMatchObject({ docChanges: 2 });
    expect(payload.perKeystroke).toEqual({
      keystrokes: 2,
      buildsPerKey: 2,
      rangesPerKey: 15,
      docBytesPerKey: 2048,
    });
  });

  it("lens_widgets carries nodes visited and bytes in the same rebuild block", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: "intro text" }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);

    rebuildStats.builds = 4;
    rebuildStats.nodesVisited = 120;
    rebuildStats.docBytesVisited = 4096;
    rebuildStats.ranges = 30;
    rebuildStats.widgetRanges = 6;
    rebuildStats.widgets = 8;
    rebuildStats.toDom = 2;
    rebuildStats.eqHits = 9;
    rebuildStats.eqMisses = 1;

    const payload = lensWidgets({}) as ToolPayload;
    expect(payload.rebuild).toEqual({
      builds: 4,
      nodesVisited: 120,
      docBytesVisited: 4096,
      ranges: 30,
      widgetRanges: 6,
      domReuse: 0.75,
      eqHitRate: 0.9,
    });
    expect(Object.keys(payload.rebuild ?? {})).toHaveLength(7);
  });

  it("both tools read diagnostic phase spans from the shared snapshot", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const doc = "intro text";
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [livePreviewPlugin] }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);
    view.dispatch({ changes: { from: doc.length, insert: "x" } });
    lens.flush();

    const statePayload = lensState() as ToolPayload;
    const widgetsPayload = lensWidgets({}) as ToolPayload;
    expect(statePayload.phaseSpans?.length).toBeGreaterThan(0);
    expect(
      statePayload.phaseSpans?.every((span) =>
        span.label.includes("diagnostic"),
      ),
    ).toBe(true);
    expect(widgetsPayload.phaseSpans).toEqual(statePayload.phaseSpans);
  });

  it("lens_state names a whole-note walk with the observed counters", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const doc = generateShapedDoc(100 * 1024, "blocks");
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [livePreviewPlugin] }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);
    view.dispatch({
      effects: setPreviewWindow.of({
        window: { from: 0, to: 4096 },
        coverage: { from: 0, to: 4000 },
        mode: "window",
      }),
    });
    rebuildStats.builds = 1;
    rebuildStats.docBytesVisited = 1450000;
    rebuildStats.nodesVisited = 12690;

    const flag = (lensState() as ToolPayload).flags?.find((f) =>
      f.startsWith("full-document-walk:"),
    );
    expect(flag).toContain("1450000 bytes materialised");
    expect(flag).toContain("12690 nodes visited");
    expect(flag).toContain("4096-byte decorated window");
  });
});
