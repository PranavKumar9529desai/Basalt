/**
 * Per-spec wall time — the attribution V8 cannot give.
 *
 * Every block widget shares one class, so a CPU profile reports the shared
 * `BlockWidget.toDOM` and cannot separate mermaid from a table. `Object.
 * defineProperty(fn, "name")` does not help either: V8 profiles read the
 * SharedFunctionInfo name from source, not the JS-visible `name` property
 * (verified against the running app). So cost attribution is measured directly,
 * in the one place the work happens.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { lens } from "../../src/perf/lens";
import { mergeSpecSummaries } from "../../src/perf/lens/specs";
import {
  recordWidget,
  setLedgerEnabled,
  widgetEvents,
} from "../../src/perf/lens/ledger";
import {
  defineBlockWidget,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import { renderModeFacet } from "../../src/preview/render-mode";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { createEditorState } from "../_helpers/parse-markdown";
import { LENS_TABLE_DOC, mountLensView } from "../_helpers/lens-view";
import { specRow } from "../_helpers/spec-summary";

interface ProbeLike {
  node: string;
}

/** A spec whose mount is deliberately slow, so the measurement is unambiguous. */
const slowSpec: BlockWidgetSpec = {
  id: "timing-slow",
  claim: (probe: ProbeLike) => probe.node === "Table",
  mount: () => {
    const started = performance.now();
    while (performance.now() - started < 4) {
      // busy wait: a timer would be clamped and drift out of the window
    }
    return { el: document.createElement("div") };
  },
  height: () => 40,
  events: "own",
  editTrigger: "explicit",
};

afterEach(() => {
  lens.detach();
});

describe("per-spec wall time", () => {
  it("accumulates separate rows without a later row overwriting an earlier one", () => {
    const merged = mergeSpecSummaries([
      [specRow("lens-table", 4)],
      [specRow("media", 9), specRow("lens-table", 2)],
    ]);

    expect(merged).toHaveLength(2);
    expect(merged.find((s) => s.specId === "lens-table")?.toDomMs).toBe(6);
    expect(merged.find((s) => s.specId === "media")?.toDomMs).toBe(9);
  });

  it("keeps the interactive ledger a bounded ring", () => {
    setLedgerEnabled(true);
    try {
      for (let i = 0; i < 600; i += 1) {
        recordWidget("toDom", "lens-table", `key-${i}`, "live", 0, 1);
      }
      const events = widgetEvents();
      expect(events).toHaveLength(512);
      expect(events[0]?.key).toBe("key-88");
    } finally {
      setLedgerEnabled(false);
    }
  });

  it("attributes mount cost to the spec that paid it", () => {
    const { view, host } = mountLensView();
    try {
      lens.attach(view);
      lens.reset();
      // Editing inside the table changes the widget's content key, so its DOM
      // cannot be reused (identity is specId + key + mode) and `toDOM` runs.
      const cell = LENS_TABLE_DOC.indexOf("| 1 | 2 |") + 5;
      view.dispatch({ changes: { from: cell, to: cell + 1, insert: "9" } });
      lens.flush();

      const summary = lens.specSummary();
      expect(summary.length).toBeGreaterThan(0);
      const row = summary.find((entry) => entry.specId === "lens-table");
      expect(row).toBeDefined();
      expect(row?.toDom).toBeGreaterThan(0);
      expect(row?.toDomMs).toBeGreaterThan(0);
      expect(row?.avgToDomMs).toBeGreaterThan(0);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("measures a slow spec above a threshold", () => {
    const doc = "| A |\n|---|\n| x |\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [
        defineBlockWidget(slowSpec),
        renderModeFacet.of("live"),
        livePreviewPlugin,
      ],
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const view = new EditorView({ state, parent: host });
    try {
      lens.attach(view);
      lens.reset();
      const cell = doc.indexOf("| x |") + 3;
      view.dispatch({ changes: { from: cell, to: cell + 1, insert: "y" } });
      lens.flush();

      const row = lens.specSummary().find((entry) => entry.specId === "timing-slow");
      expect(row?.toDom).toBeGreaterThan(0);
      // 4ms busy wait: 2ms is a safe floor across scheduler noise.
      expect(row?.toDomMs ?? 0).toBeGreaterThan(2);
    } finally {
      view.destroy();
      host.remove();
    }
  });
});
