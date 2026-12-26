import { describe, expect, it } from "vitest";
import type { Extension } from "@codemirror/state";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  codeFolding,
  foldAll,
  foldEffect,
  foldable,
  foldedRanges,
  unfoldAll,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { foldIndicatorExtension } from "../../src/preview/fold-indicator";
import { foldSettingsExtensions } from "../../src/preview/folds";
import { calloutFoldOwnership } from "../../src/preview/callouts";
import { isFoldableLine } from "../../src/preview/folds";
import { createEditorExtensionGroups } from "../../src/editor-groups";
import {
  livePreviewPlugin,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
} from "../../src/block-widgets/registry";
import { noteEmbedBlockSpec } from "../../src/block-widgets/note-embed-widget";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { createEditorState } from "../_helpers";

function makeView(doc: string, extra: Extension[] = []) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    extensions: [
      markdown(),
      codeFolding(),
      foldIndicatorExtension,
      calloutFoldOwnership,
      ...extra,
    ],
  });
  ensureCompleteParse(state);
  const view = new EditorView({ parent, state });
  forceCompleteParse(view);
  return { view, parent };
}

describe("fold indicator", () => {
  it("renders a chevron on a foldable heading and toggles the fold", () => {
    const { view, parent } = makeView("# Heading\n\nbody\n\n## Next\n\nmore");
    const indicator = view.dom.querySelector<HTMLElement>(".cm-fold-indicator");
    expect(indicator).not.toBeNull();

    indicator!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(foldedRanges(view.state).size).toBe(1);
    expect(
      view.dom.querySelector(".cm-fold-indicator.is-collapsed"),
    ).not.toBeNull();

    view.dom
      .querySelector<HTMLElement>(".cm-fold-indicator.is-collapsed")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(foldedRanges(view.state).size).toBe(0);

    view.destroy();
    parent.remove();
  });

  it("unfolds a range when an edit lands inside it", () => {
    const { view, parent } = makeView("# Heading\n\nbody\n\n## Next\n\nmore");
    const range = foldable(view.state, 0, view.state.doc.line(1).to);
    expect(range).not.toBeNull();
    view.dispatch({ effects: foldEffect.of(range!) });
    expect(foldedRanges(view.state).size).toBe(1);

    // Insert into the hidden body.
    view.dispatch({ changes: { from: range!.from + 2, insert: "x" } });
    expect(foldedRanges(view.state).size).toBe(0);

    view.destroy();
    parent.remove();
  });

  it("keeps a fold when a replacement starts before it", () => {
    const { view, parent } = makeView("# Heading\n\nbody\n\n## Next\n\nmore");
    const range = foldable(view.state, 0, view.state.doc.line(1).to)!;
    view.dispatch({ effects: foldEffect.of(range) });
    expect(foldedRanges(view.state).size).toBe(1);

    // Replace from inside the heading through the fold's first boundary. The
    // edit starts before the fold; Obsidian keeps it.
    view.dispatch({ changes: { from: 5, to: 10, insert: "x" } });
    expect(foldedRanges(view.state).size).toBe(1);

    view.destroy();
    parent.remove();
  });

  it("keeps folded chevrons visible and unfolds with document unfold-all", () => {
    const { view, parent } = makeView(
      "# One\n\na\n\n# Two\n\nb\n\n# Three\n\nc",
    );
    foldAll(view);
    expect(foldedRanges(view.state).size).toBeGreaterThan(1);

    // The folded chevrons must still be present for the visible headings.
    expect(
      view.dom.querySelector(".cm-fold-indicator.is-collapsed"),
    ).not.toBeNull();
    unfoldAll(view);
    expect(foldedRanges(view.state).size).toBe(0);

    view.destroy();
    parent.remove();
  });

  it("hides all generic chevrons when both fold providers are off", () => {
    const { view, parent } = makeView("# Heading\nbody\n\n  indented", [
      foldSettingsExtensions({ foldHeading: false, foldIndent: false }),
    ]);
    expect(view.dom.querySelector(".cm-fold-indicator")).toBeNull();
    view.destroy();
    parent.remove();
  });

  it("probes a visible heading and indented continuation in a large document", () => {
    const doc = ["# Heading", "  first", "    nested", ...Array(20_000).fill("tail")].join("\n");
    const { view, parent } = makeView(doc);
    expect(isFoldableLine(view.state, 0)).toBe(true);
    expect(isFoldableLine(view.state, view.state.doc.line(2).from)).toBe(true);
    expect(view.dom.querySelector(".cm-fold-indicator")).not.toBeNull();
    view.destroy();
    parent.remove();
  });

  it("keeps secondary selection and cursor layers in the base group", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const groups = createEditorExtensionGroups({
      onFetchLinks: async () => [],
      onFetchTags: async () => [],
      onOpenLink: () => {},
      includeDefaultTheme: false,
    });
    const view = new EditorView({
      parent,
      doc: "primary secondary cursor",
      selection: EditorSelection.create([
        EditorSelection.range(0, 7),
        EditorSelection.range(8, 17),
        EditorSelection.cursor(18),
      ]),
      extensions: groups.base,
    });
    expect(view.dom.querySelector(".cm-selectionLayer")).not.toBeNull();
    expect(view.dom.querySelector(".cm-cursorLayer")).not.toBeNull();
    view.destroy();
    parent.remove();
  });

  it("keeps an embedded reading surface's fold in its own editor state", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const state = createEditorState("![[Target]]", {
      selection: 0,
      extensions: [
        codeFolding(),
        foldIndicatorExtension,
        calloutFoldOwnership,
        livePreviewPlugin,
        blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
        blockHostFacet.of({
          sourcePath: () => "Host.md",
          findLinkTarget: () => ({
            path: "Target.md",
            type: "note",
            leafKind: "markdown",
          }),
          readNoteText: async () => "# Heading\n\nbody\n\n## Next\n\nmore",
        }),
        blockWidgetKernel,
      ],
    });
    ensureCompleteParse(state);
    const view = new EditorView({ parent, state });
    forceCompleteParse(view);
    view.dispatch({ effects: setPreviewFocus.of(true) });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const inner = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-fold-indicator",
    );
    expect(inner).not.toBeNull();
    inner!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).not.toBeNull();
    // The host note's fold state stays untouched by the embedded fold.
    expect(foldedRanges(view.state).size).toBe(0);
    view.destroy();
    parent.remove();
  });

  it("leaves callout header chrome to the callout but keeps body chevrons", () => {
    const callout = makeView("> [!note] Title\n> - a\n>   - b\n>   - c");
    const indicators = [
      ...callout.view.dom.querySelectorAll<HTMLElement>(".cm-fold-indicator"),
    ];
    expect(indicators).toHaveLength(1);
    const line = callout.view.state.doc.lineAt(
      callout.view.posAtDOM(indicators[0]),
    );
    expect(line.number).toBe(2);
    callout.view.destroy();
    callout.parent.remove();

    const quote = makeView("> quote\n> more");
    expect(quote.view.dom.querySelector(".cm-fold-indicator")).not.toBeNull();
    quote.view.destroy();
    quote.parent.remove();
  });
});
