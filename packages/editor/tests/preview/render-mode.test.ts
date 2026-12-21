/**
 * Reading mode (renderMode === "reading") must fully render — never reveal raw
 * markdown syntax on the caret line. This guards the ADR-022 single-renderer
 * regression where the shared live-preview engine kept revealing `# Heading`
 * (and kept tables/DQL raw) because the caret still exists in reading mode.
 *
 * Edit mode (default renderMode "live") must keep the WYSIWYM cursor-reveal.
 */
import { describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { buildPreviewState } from "../../src/preview/collector";
import { renderModeReading } from "../../src/preview/render-mode";
import { registerBlockWidget } from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { dqlBlockSpec } from "../../src/block-widgets/dql-widget";
import { setEditSession } from "../../src/preview/edit-session";
import { basaltMarkdownExtensions } from "../_helpers";

function stateFor(
  doc: string,
  mode?: Extension,
): { state: EditorState; doc: string } {
  const extensions: Extension[] = [
    markdown({
      base: markdownLanguage,
      extensions: basaltMarkdownExtensions,
    }),
    livePreviewPlugin,
    registerBlockWidget(tableBlockSpec),
    registerBlockWidget(dqlBlockSpec),
  ];
  if (mode) extensions.push(mode);
  const state = EditorState.create({
    doc,
    extensions,
  });
  return { state, doc };
}

/** Collect the spec ids of all block-widget decorations. */
function widgetNames(state: EditorState): string[] {
  // State-only fixtures have no view: `true` simulates the focused editor the
  // cursor-reveal tests describe (an unfocused one keeps blocks rendered).
  const field = buildPreviewState(state, true);
  const out: string[] = [];
  field.decorations.between(0, state.doc.length, (_f, _t, value) => {
    const widget = (value.spec as { widget?: { descriptor?: { specId?: string } } })
      .widget;
    if (widget?.descriptor?.specId) out.push(widget.descriptor.specId);
  });
  return out;
}

/** Collect inline mark decoration classes that cover the given range. */
function marksIn(state: EditorState, from: number, to: number): string[] {
  const field = buildPreviewState(state, true);
  const out: string[] = [];
  field.decorations.between(from, to, (_f, _t, value) => {
    if (value.spec.class) out.push(String(value.spec.class));
  });
  return out;
}

/** Concealed ranges (widget-less replaces) overlapping `[from, to]`. */
function hidesIn(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const field = buildPreviewState(state, true);
  const out: { from: number; to: number }[] = [];
  field.decorations.between(from, to, (f, t, value) => {
    const spec = value.spec;
    if (spec.class === undefined && spec.widget === undefined) {
      out.push({ from: f, to: t });
    }
  });
  return out;
}

describe("reading mode fully renders (renderMode facet)", () => {
  it("conceals the heading marker even with the caret on the heading", () => {
    // Caret at index 0 = right on "# Heading"
    const { state } = stateFor("# Heading\n", renderModeReading);
    // A widget-less replace over "# " means the raw marker is gone (rendered).
    expect(hidesIn(state, 0, 1)).toEqual([{ from: 0, to: 2 }]);
  });

  it("renders a table widget with the caret inside the table (reading mode)", () => {
    const table = "| A | B |\n|---|---|\n| 1 | 2 |";
    // Caret at index 0 sits inside the table's first line.
    const { state } = stateFor(table, renderModeReading);
    expect(widgetNames(state)).toContain("table-block");
  });

  it("renders a DQL result widget with the caret inside the block (reading mode)", () => {
    const dql = '```dql\nTABLE FROM "docs"\n```';
    // Caret at index 0 sits inside the dql fenced code block.
    const { state } = stateFor(dql, renderModeReading);
    expect(widgetNames(state)).toContain("dql");
  });
});

describe("live preview keeps cursor-reveal (renderMode 'live')", () => {
  it("reveals the heading marker when the caret is on the heading", () => {
    const { state } = stateFor("# Heading\n");
    const classes = marksIn(state, 0, 1);
    expect(classes).toContain("cm-live-block-mark");
    expect(hidesIn(state, 0, 1)).toHaveLength(0);
  });

  it("keeps the table rendered with the caret inside it until raw mode is toggled (live preview)", () => {
    const table = "| A | B |\n|---|---|\n| 1 | 2 |";
    const { state } = stateFor(table);
    // Caret inside → table stays rendered in live preview
    expect(widgetNames(state)).toContain("table-block");

    // Toggling raw mode collapses to raw source
    const rawState = state.update({
      effects: setEditSession.of({ from: 0, to: table.length, kind: "table" }),
    }).state;
    expect(widgetNames(rawState)).not.toContain("table-block");
  });

  it("keeps the DQL block raw with the caret inside it (live preview)", () => {
    const dql = '```dql\nTABLE FROM "docs"\n```';
    const { state } = stateFor(dql);
    expect(widgetNames(state)).not.toContain("dql");
  });

  it("keeps closing backticks visible and unhidden when DQL block is in raw mode under caret", () => {
    const dql = '```dql\nTABLE FROM "docs"\n```';
    // Caret at index 0 (line 1). Closing fence is at index 26..29.
    const { state } = stateFor(dql);
    expect(hidesIn(state, 26, 29)).toHaveLength(0);
  });
});
