/**
 * `livePreviewField` rebuild policy.
 *
 * A transaction rebuilds the window only when the document, the tree, the
 * decoration style, the viewport coverage or one of the explicitly allowed
 * block-level effects changed. Everything else in `tr.effects` maps:
 * CodeMirror itself appends `scrollIntoView` to many transactions, and the
 * slash menu, composer and suggestions dispatch their own effects on nearly
 * every keystroke.
 */
import { describe, expect, it } from "vitest";
import {
  Compartment,
  EditorState,
  StateEffect,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { codeFolding, foldEffect, unfoldEffect } from "@codemirror/language";
import {
  SearchQuery,
  closeSearchPanel,
  openSearchPanel,
  search,
  setSearchQuery,
} from "@codemirror/search";
import { createBasaltGrammar } from "../../src/syntax/registry";
import {
  inlineDecorations,
  livePreviewField,
  livePreviewPlugin,
  rebuildPreview,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { TaskCheckboxWidget } from "../../src/input/task-list";
import { setCalloutRaw } from "../../src/preview/callout-raw";
import {
  setTableRawMode,
  tableRawModeField,
} from "../../src/block-widgets/table-state";
import { compositionField, setComposing } from "../../src/preview/composition";
import {
  setSlashLatchEffect,
  slashGateOpen,
  slashLatchField,
} from "../../src/insert/engine";

const baseExtensions: Extension[] = [
  markdown({ base: markdownLanguage, extensions: createBasaltGrammar() }),
  codeFolding(),
  search(),
  tableRawModeField,
  slashLatchField,
  livePreviewPlugin,
];

function createState(doc = "hello"): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor: 0 },
    extensions: baseExtensions,
  });
}

/** `rebuilt` after one effect-only transaction: false means the cached sets
 *  were mapped instead of re-walking the window. */
function rebuiltAfter(
  state: EditorState,
  effects: StateEffect<unknown> | readonly StateEffect<unknown>[],
): boolean {
  return state.update({ effects }).state.field(livePreviewField).rebuilt;
}

describe("livePreviewField effect allowlist", () => {
  it("maps effects that cannot change block-level decorations", () => {
    const state = createState();
    // CodeMirror appends this to ordinary scrolling/selection dispatches.
    expect(rebuiltAfter(state, EditorView.scrollIntoView(0))).toBe(false);
    // Slash menu latch: menu chrome only.
    expect(rebuiltAfter(state, setSlashLatchEffect.of(0))).toBe(false);
    // Gate effects map; the release is judged by the next real update.
    expect(rebuiltAfter(state, setComposing.of(false))).toBe(false);
  });

  it("rebuilds for raw-mode, fold, search and explicit rebuild effects", () => {
    const state = createState("> [!note] Title\n> body");
    expect(rebuiltAfter(state, setCalloutRaw.of({ from: 0, to: 6 }))).toBe(true);
    // The field already holds null: only the effect allowlist can force this.
    expect(rebuiltAfter(state, setTableRawMode.of(null))).toBe(true);
    expect(rebuiltAfter(state, foldEffect.of({ from: 0, to: 5 }))).toBe(true);
    expect(rebuiltAfter(state, unfoldEffect.of({ from: 0, to: 5 }))).toBe(true);
    expect(
      rebuiltAfter(state, setSearchQuery.of(new SearchQuery({ search: "body" }))),
    ).toBe(true);
    expect(rebuiltAfter(state, rebuildPreview.of(null))).toBe(true);
    expect(rebuiltAfter(state, StateEffect.appendConfig.of([]))).toBe(true);
    expect(rebuiltAfter(state, StateEffect.reconfigure.of(baseExtensions))).toBe(
      true,
    );
  });

  it("setComposing gates both the block field and the slash menu", () => {
    const state = createState("");
    expect(slashGateOpen(state, 0)).toBe(true);

    const composing = state.update({ effects: setComposing.of(true) }).state;
    expect(composing.field(compositionField)).toBe(true);
    expect(composing.field(livePreviewField).rebuilt).toBe(false);
    expect(slashGateOpen(composing, 0)).toBe(false);

    const released = composing.update({ effects: setComposing.of(false) }).state;
    expect(released.field(compositionField)).toBe(false);
    expect(slashGateOpen(released, 0)).toBe(true);
    expect(released.field(livePreviewField).rebuilt).toBe(true);
  });
});

function mountView(
  doc: string,
  extra: Extension[] = [],
): { view: EditorView; parent: HTMLElement } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    selection: { anchor: 0 },
    extensions: [...baseExtensions, ...extra],
  });
  return { view: new EditorView({ state, parent }), parent };
}

/** True when the inline tier conceals exactly `[from, to]`. */
function concealedInline(view: EditorView, from: number, to: number): boolean {
  let found = false;
  view
    .plugin(inlineDecorations)!
    .decorations.between(from, to, (f, t, deco) => {
      if (
        f === from &&
        t === to &&
        deco.spec.class === undefined &&
        deco.spec.widget === undefined
      ) {
        found = true;
      }
    });
  return found;
}

function checkboxCount(state: EditorState): number {
  let count = 0;
  state
    .field(livePreviewField)
    .blockDecorations.between(0, state.doc.length, (_f, _t, deco) => {
      if (deco.spec.widget instanceof TaskCheckboxWidget) count += 1;
    });
  return count;
}

describe("livePreviewField reconfigure invalidation", () => {
  it("rebuilds the field and re-projects the inline tier when a compartment reconfigures render mode", () => {
    const compartment = new Compartment();
    const { view, parent } = mountView("# Heading", [compartment.of([])]);
    try {
      view.dispatch({ effects: setPreviewFocus.of(true) });
      // Live mode reveals the marker under the caret.
      expect(concealedInline(view, 0, 2)).toBe(false);

      // `Compartment.reconfigure` dispatches a private effect, not
      // `StateEffect.reconfigure`; the transaction flag is the signal.
      view.dispatch({
        effects: compartment.reconfigure(renderModeFacet.of("reading")),
      });

      expect(view.state.field(livePreviewField).rebuilt).toBe(true);
      // The inline tier re-projected the reading-mode build: the marker is
      // concealed again even under the caret.
      expect(concealedInline(view, 0, 2)).toBe(true);
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it("forces a block rebuild for a reconfigure that changes no preview style", () => {
    const compartment = new Compartment();
    const { view, parent } = mountView("plain text", [compartment.of([])]);
    try {
      view.dispatch({ effects: setPreviewFocus.of(true) });
      view.dispatch({
        effects: compartment.reconfigure(EditorState.tabSize.of(8)),
      });
      expect(view.state.field(livePreviewField).rebuilt).toBe(true);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});

describe("livePreviewField search panel invalidation", () => {
  it("rebuilds on panel close and re-conceals a search-revealed marker", () => {
    const { view, parent } = mountView("- [x] Ship");
    try {
      openSearchPanel(view);
      view.dispatch({
        effects: setSearchQuery.of(new SearchQuery({ search: "[x]" })),
      });
      view.dispatch({ effects: setPreviewFocus.of(true) });
      // The active hit reveals the marker, so no checkbox is emitted.
      expect(checkboxCount(view.state)).toBe(0);

      // `closeSearchPanel` dispatches search's private `togglePanel` effect.
      closeSearchPanel(view);

      expect(view.state.field(livePreviewField).rebuilt).toBe(true);
      expect(checkboxCount(view.state)).toBe(1);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
