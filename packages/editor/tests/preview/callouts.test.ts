/**
 * Tier 2 — preview handler tests for `src/preview/callouts.ts`
 * (`handleCalloutNode`, `CalloutHeaderWidget`).
 *
 * Behavior contract:
 *  - Only `Blockquote` nodes are considered; the first line must match
 *    `CALLOUT_RE = /^>[ \t]?\[!([^\]]+)\]([+-]?)(?:[ \t]+(.*))?$/`.
 *    Obsidian's grammar: the type is everything up to `]` (words and spaces
 *    included), `+`/`-` are adjacent, and a title is separated by a space.
 *  - Every owned line gets `cm-callout` + `cm-callout-<data-callout>`; the first
 *    and last owned lines additionally get `cm-callout-first`/`-last`.
 *  - The header line is replaced with `CalloutHeaderWidget` unless the caret
 *    is on it (raw-source reveal).
 *  - A nested callout owns its own lines: the outer handler skips them.
 *  - `-` folds the body only while the caret is outside the callout; the body
 *    range is replaced by a block widget and the walk must not descend.
 *  - The chevron toggles view state only: the note keeps its authored marker.
 */
import { describe, expect, it } from "vitest";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import {
  SearchQuery,
  openSearchPanel,
  search,
  setSearchQuery,
} from "@codemirror/search";
import type { SyntaxNode } from "@lezer/common";
import { CalloutHeaderWidget } from "../../src/preview/callout-header";
import {
  calloutFoldField,
  calloutFoldOverride,
} from "../../src/preview/callout-fold";
import { calloutRawField, isCalloutRaw, setCalloutRaw } from "../../src/preview/callout-raw";
import { handleCalloutNode } from "../../src/preview/callouts";
import { rebuildPreview, livePreviewPlugin } from "../../src/preview/live-preview";
import { renderModeFacet } from "../../src/preview/render-mode";
import { handleBlockWidgetsNode } from "../../src/block-widgets/registry";
import type { BlockWidgetSpec } from "../../src/block-widgets/registry";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import {
  editSessionField,
  setEditSession,
} from "../../src/preview/edit-session";
import {
  createEditorState,
  makeContext,
  makeCollector,
} from "../_helpers";

function firstCalloutNode(state: EditorState): SyntaxNode | null {
  // Force full coverage: under suite load CM's create-time parse budget can
  // leave a prefix, and a nested callout would then be missing.
  const tree =
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
  let node: SyntaxNode | null = null;
  tree.iterate({
    enter(n) {
      if (n.name === "Blockquote") {
        node = n.node;
        return false;
      }
    },
  });
  return node;
}

interface RunOptions {
  focused?: boolean;
  extensions?: Extension[];
  /** Open the find panel with this query before running the handler. */
  search?: string;
  /** Dispatch this raw-callout override first. */
  raw?: { from: number; to: number };
  /** Use a non-empty selection instead of the collapsed `headPos` caret. */
  selection?: { anchor: number; head: number };
}

/** Open the find panel (the highlighter paints only then) and set a query,
 *  returning the resulting immutable state. */
function withSearch(state: EditorState, query: string): EditorState {
  const view = new EditorView({ state });
  openSearchPanel(view);
  view.dispatch({
    effects: setSearchQuery.of(new SearchQuery({ search: query })),
  });
  const next = view.state;
  view.destroy();
  return next;
}

function run(doc: string, headPos: number, opts: RunOptions = {}) {
  const { ctx: base, state: initial } = makeContext(doc, {
    headPos: opts.selection?.head ?? headPos,
    focused: opts.focused,
    extensions: [calloutRawField, search(), ...(opts.extensions ?? [])],
  });
  let state = opts.selection
    ? initial.update({ selection: opts.selection }).state
    : initial;
  if (opts.raw) {
    state = state.update({ effects: setCalloutRaw.of(opts.raw) }).state;
  }
  if (opts.search !== undefined) state = withSearch(state, opts.search);
  const ctx = { ...base, state };
  const node = firstCalloutNode(state);
  expect(node).not.toBeNull();
  const c = makeCollector();
  const ref: never = {
    from: node!.from,
    to: node!.to,
    type: { name: "Blockquote" },
    node,
  } as never;
  const handled = handleCalloutNode(ref, ctx, c);
  return { handled, lines: c.lines, replaces: c.replaces, state };
}

describe("handleCalloutNode", () => {
  it("classes every owned line and keeps the header raw while the caret is on it", () => {
    const doc = "> [!note] Title\n> body line";
    const { handled, lines, replaces } = run(doc, 2);
    expect(handled).toEqual({ callout: true, collapsed: false });
    expect(replaces).toHaveLength(0);
    expect(lines).toEqual([
      { pos: 0, className: "cm-callout" },
      { pos: 0, className: "cm-callout-note" },
      { pos: 0, className: "cm-callout-first" },
      { pos: 16, className: "cm-callout" },
      { pos: 16, className: "cm-callout-note" },
      { pos: 16, className: "cm-callout-last" },
    ]);
  });

  it("replaces only the header line when the caret is on a body line", () => {
    const doc = "> [!note] Title\n> body line";
    const { handled, replaces } = run(doc, 20);
    expect(handled).toEqual({ callout: true, collapsed: false });
    expect(replaces).toHaveLength(1);
    expect(replaces[0].from).toBe(0);
    expect(replaces[0].to).toBe(15); // first line text "> [!note] Title"
    expect(replaces[0].widget).toBeInstanceOf(CalloutHeaderWidget);
  });

  it("resolves the class from the authored callout type", () => {
    const doc = "> [!warning] Danger";
    const { lines } = run(doc, 5);
    const classes = lines.map((l) => l.className);
    expect(classes).toContain("cm-callout-warning");
    expect(classes).toContain("cm-callout");
  });

  it("renders a header widget for an off-header caret on a multi-line callout", () => {
    const doc = "> [!warning] Danger\n> lines\n> here";
    const { replaces } = run(doc, 30);
    expect(replaces).toHaveLength(1);
    expect(replaces[0].widget).toBeInstanceOf(CalloutHeaderWidget);
  });

  it("returns callout:false for a blockquote that is not a callout", () => {
    const { handled, lines, replaces } = run("> plain quote", 5);
    expect(handled).toEqual({ callout: false, collapsed: false });
    expect(lines).toHaveLength(0);
    expect(replaces).toHaveLength(0);
  });

  it("handles the bare `> [!tip]` marker", () => {
    const doc = "> [!tip]\n\nafter";
    const { handled, replaces, lines } = run(doc, doc.indexOf("after"));
    expect(handled.callout).toBe(true);
    expect(replaces).toHaveLength(1);
    expect(replaces[0].widget).toBeInstanceOf(CalloutHeaderWidget);
    expect(lines).toEqual([
      { pos: 0, className: "cm-callout" },
      { pos: 0, className: "cm-callout-tip" },
      { pos: 0, className: "cm-callout-first" },
      { pos: 0, className: "cm-callout-last" },
    ]);
  });

  it("folds a `-` callout only while the caret is outside it", () => {
    const doc = "before\n\n> [!tip]- Folded\n> body\n\nafter";
    const outside = run(doc, 0);
    expect(outside.handled.collapsed).toBe(true);
    expect(outside.replaces.some((r) => r.block)).toBe(true);

    const inside = run(doc, doc.indexOf("> body") + 3);
    expect(inside.handled.collapsed).toBe(false);
  });

  it("keeps a folded callout folded when the caret sits in its body but the pane is blurred", () => {
    const doc = "before\n\n> [!tip]- Folded\n> body\n\nafter";
    const blurred = run(doc, doc.indexOf("body"), { focused: false });
    expect(blurred.handled.collapsed).toBe(true);
    expect(blurred.replaces.some((r) => r.block)).toBe(true);
  });

  it("keeps a folded callout folded in reading mode even with the caret in its body", () => {
    const doc = "before\n\n> [!tip]- Folded\n> body\n\nafter";
    const reading = run(doc, doc.indexOf("body"), {
      extensions: [renderModeFacet.of("reading")],
    });
    expect(reading.handled.collapsed).toBe(true);
  });

  it("keeps the header rendered during a non-empty drag selection (ADR-0142)", () => {
    const doc = "> [!note] Title\n> body line";
    const { replaces } = run(doc, 0, {
      selection: { anchor: 0, head: doc.indexOf("Title") + 2 },
    });
    expect(
      replaces.some((r) => r.widget instanceof CalloutHeaderWidget),
    ).toBe(true);
  });

  it("paints a nested callout's rows with the parent card", () => {
    const doc = "> [!question] Outer\n> body\n> > [!todo] Inner\n> > nested";
    const { lines } = run(doc, 0);
    const at = (pos: number) =>
      lines.filter((l) => l.pos === pos).map((l) => l.className);
    // The inner rows keep the outer card (under the inner's own colours) …
    const innerHeader = at(doc.indexOf("> > [!todo]"));
    expect(innerHeader).toContain("cm-callout");
    expect(innerHeader).toContain("cm-callout-under-question");
    // …and the outer body row is part of the same card.
    expect(at(doc.indexOf("> body"))).toContain("cm-callout-question");
  });

  it("treats a multi-word marker as the type and derives the title", () => {
    const doc = "> [!Clean eating]\n> - [ ] task";
    const { handled, replaces, lines } = run(doc, doc.indexOf("task"));
    expect(handled.callout).toBe(true);
    // Obsidian's `data-callout` value: unknown types keep their own class and
    // fall back to the note card through CSS, not alias mapping.
    expect(lines.map((l) => l.className)).toContain("cm-callout-clean-eating");

    const el = (replaces[0].widget as CalloutHeaderWidget).toDOM();
    expect(el.getAttribute("data-callout")).toBe("clean-eating");
    // No authored title: Obsidian synthesizes it from the type, hyphens as
    // spaces and the first letter uppercased.
    expect(el.querySelector(".cm-callout-title")?.textContent).toBe(
      "Clean eating",
    );
    expect(el.querySelector(".cm-callout-fold")).toBeNull();
  });

  it("requires a separator before the title and adjacency for the fold", () => {
    expect(run("> [!note]Title", 0).handled.callout).toBe(false);

    const doc = "> [!note] - dash title\n> body";
    const el = (
      run(doc, doc.indexOf("body")).replaces[0].widget as CalloutHeaderWidget
    ).toDOM();
    expect(el.querySelector(".cm-callout-title")?.textContent).toBe(
      "- dash title",
    );
    expect(el.querySelector(".cm-callout-fold")).toBeNull();
  });

  it("renders the chevron only for an authored `+`/`-`", () => {
    const bare = new CalloutHeaderWidget("note", "Title", "", false, 0).toDOM();
    expect(bare.querySelector(".cm-callout-fold")).toBeNull();

    const expanded = new CalloutHeaderWidget(
      "note",
      "Title",
      "+",
      false,
      0,
    ).toDOM();
    const open = expanded.querySelector(".cm-callout-fold");
    expect(open).not.toBeNull();
    expect(open!.classList.contains("is-collapsed")).toBe(false);
    expect(open!.getAttribute("aria-expanded")).toBe("true");
    expect(open!.querySelector("svg")).not.toBeNull();

    const collapsed = new CalloutHeaderWidget(
      "note",
      "Title",
      "-",
      true,
      0,
    ).toDOM();
    const shut = collapsed.querySelector(".cm-callout-fold")!;
    expect(shut.classList.contains("is-collapsed")).toBe(true);
    expect(shut.getAttribute("aria-expanded")).toBe("false");
  });

  it("toggles fold view state without editing the note", () => {
    const mount = (line: string) => {
      const state = EditorState.create({
        doc: `${line}\n> body`,
        extensions: [markdown(), calloutFoldField],
      });
      const view = new EditorView({ state });
      document.body.appendChild(view.dom);
      return view;
    };
    const click = (view: EditorView, fold: string, collapsed: boolean) => {
      new CalloutHeaderWidget("note", "Title", fold, collapsed, 0)
        .toDOM(view)
        .querySelector<HTMLElement>(".cm-callout-fold")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    };

    const open = mount("> [!note]+ Title");
    click(open, "+", false);
    expect(open.state.doc.line(1).text).toBe("> [!note]+ Title");
    expect(calloutFoldOverride(open.state, 0)).toBe(true);
    click(open, "+", true);
    expect(calloutFoldOverride(open.state, 0)).toBe(false);
    expect(open.state.doc.line(1).text).toBe("> [!note]+ Title");
    open.destroy();
    open.dom.remove();
  });
});

function firstNode(state: EditorState, name: string): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === name) {
        found = n.node;
        return false;
      }
    },
  });
  return found;
}

describe("callout source reveal policy", () => {
  const doc = "> [!note] Title\n> body";
  const raw = { from: 0, to: doc.length };

  it("conceals raw callout source in a blurred pane", () => {
    const classes = (lines: { className: string }[]) =>
      lines.map((line) => line.className);

    const focused = run(doc, 2, { raw });
    expect(classes(focused.lines)).toContain("cm-callout-raw");

    const blurred = run(doc, 2, { raw, focused: false });
    expect(classes(blurred.lines)).not.toContain("cm-callout-raw");
    // The card renders again: the header is a widget, not raw text.
    expect(
      blurred.replaces.some((r) => r.widget instanceof CalloutHeaderWidget),
    ).toBe(true);
  });

  it("forces raw callout source when a find match overlaps it", () => {
    // A folded callout hides its body behind a block widget; a find hit inside
    // that body opens the source instead of staying invisible.
    const folded = "> [!tip]- Folded\n> hidden body";
    const collapsed = run(folded, 0);
    expect(collapsed.replaces.some((r) => r.block)).toBe(true);

    const searched = run(folded, 0, { search: "hidden" });
    expect(searched.lines.map((line) => line.className)).toContain(
      "cm-callout-raw",
    );
    expect(searched.replaces.some((r) => r.block)).toBe(false);
  });

  it("keeps the header rendered when the callout is blurred", () => {
    const blurred = run(doc, 2, { focused: false });
    expect(
      blurred.replaces.some((r) => r.widget instanceof CalloutHeaderWidget),
    ).toBe(true);
  });
});

describe("raw table reveal policy", () => {
  const doc = "| a | b |\n|---|---|\n| 1 | 2 |";

  function runTable(opts: { focused?: boolean; search?: string } = {}) {
    let state = createEditorState(doc, {
      selection: 4,
      extensions: [editSessionField, search()],
    });
    state = state.update({
      effects: setEditSession.of({ from: 0, to: doc.length, kind: "table" }),
    }).state;
    if (opts.search !== undefined) state = withSearch(state, opts.search);
    const node = firstNode(state, "Table")!;
    const collector = makeCollector();
    const result = handleBlockWidgetsNode(
      { from: node.from, to: node.to, type: { name: "Table" }, node } as never,
      {
        headPos: 4,
        window: { from: 0, to: doc.length },
        state,
        hasFocus: opts.focused ?? true,
        codeBlockRanges: [],
      },
      collector,
      [tableBlockSpec],
      {},
    );
    return { result, replaces: collector.replaces };
  }

  it("renders the table in a blurred pane even while raw mode is set", () => {
    expect(runTable({ focused: true }).result.widgeted).toBe(false);
    expect(runTable({ focused: false }).result.widgeted).toBe(true);
  });

  it("forces raw table source when a find match overlaps it", () => {
    expect(runTable({ focused: false, search: "1" }).result.widgeted).toBe(
      false,
    );
  });
});

describe("block widget reveal policy", () => {
  const revealSpec: BlockWidgetSpec = {
    id: "test-reveal",
    claim: () => true,
    height: () => 10,
    events: "editor",
    editTrigger: "caret",
    mount: () => ({ el: document.createElement("div") }),
  };

  function runProbe(
    selection: number | { anchor: number; head: number },
    focused = true,
  ) {
    const doc = "alpha beta gamma";
    const state = createEditorState(doc, { selection });
    const node = firstNode(state, "Paragraph")!;
    const collector = makeCollector();
    const result = handleBlockWidgetsNode(
      { from: node.from, to: node.to, type: { name: "Paragraph" }, node } as never,
      {
        headPos: typeof selection === "number" ? selection : selection.head,
        window: { from: 0, to: doc.length },
        state,
        hasFocus: focused,
        codeBlockRanges: [],
      },
      collector,
      [revealSpec],
      {},
    );
    return { result, replaces: collector.replaces };
  }

  it("reveals the source for a collapsed caret inside the span", () => {
    expect(runProbe(5).result.widgeted).toBe(false);
  });

  it("keeps the widget rendered during a non-empty drag selection (ADR-0142)", () => {
    expect(runProbe({ anchor: 0, head: 10 }).result.widgeted).toBe(true);
  });

  it("keeps the widget rendered in a blurred pane", () => {
    expect(runProbe(5, false).result.widgeted).toBe(true);
  });
});

describe("callout chrome hover tracking", () => {
  function mount(doc: string): EditorView {
    const state = EditorState.create({
      doc,
      extensions: [markdown(), livePreviewPlugin],
    });
    const view = new EditorView({ state });
    ensureSyntaxTree(view.state, view.state.doc.length, 10_000);
    view.dispatch({ effects: rebuildPreview.of(null) });
    document.body.appendChild(view.dom);
    return view;
  }

  it("keeps the hovered callout under the ring after an edit above it", () => {
    const doc = "> [!note] First\n> one\n\n> [!tip] Second\n> two";
    const view = mount(doc);
    const secondStart = doc.indexOf("> [!tip]");
    const lines = [
      ...view.dom.querySelectorAll<HTMLElement>(".cm-line.cm-callout"),
    ];
    const target = lines.find((line) => view.posAtDOM(line) >= secondStart);
    expect(target).toBeDefined();
    target!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    expect(view.dom.querySelector(".cm-callout-source")).not.toBeNull();

    const inserted = "intro\n\n";
    view.dispatch({ changes: { from: 0, insert: inserted } });

    const chip = view.dom.querySelector<HTMLElement>(".cm-callout-source");
    expect(chip).not.toBeNull();
    chip!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    // The chip toggles the callout that was hovered, mapped to its new
    // position: the first callout stays rendered.
    expect(isCalloutRaw(view.state, secondStart + inserted.length)).toBe(true);
    expect(isCalloutRaw(view.state, doc.indexOf("> [!note]") + inserted.length)).toBe(
      false,
    );
    view.destroy();
    view.dom.remove();
  });
});
