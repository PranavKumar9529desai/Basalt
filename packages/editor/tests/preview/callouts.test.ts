/**
 * Tier 2 — preview handler tests for `src/preview/callouts.ts`
 * (`handleCalloutNode`, `CalloutHeaderWidget`).
 *
 * Behavior contract:
 *  - Only `Blockquote` nodes are considered; the first line must match
 *    `CALLOUT_RE = /^>\s*\[!([a-zA-Z]+)\]([+-]?)(?:\s+(.*))?$/`.
 *  - Every owned line gets `cm-callout` + `cm-callout-<canonical>`; the first
 *    and last owned lines additionally get `cm-callout-first`/`-last`.
 *  - The header line is replaced with `CalloutHeaderWidget` unless the caret
 *    is on it (raw-source reveal).
 *  - A nested callout owns its own lines: the outer handler skips them.
 *  - `-` folds the body only while the caret is outside the callout; the body
 *    range is replaced by a block widget and the walk must not descend.
 */
import { describe, expect, it } from "vitest";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import type { SyntaxNode } from "@lezer/common";
import { CalloutHeaderWidget } from "../../src/preview/callout-header";
import { handleCalloutNode } from "../../src/preview/callouts";
import { makeContext, makeCollector } from "../_helpers";

function firstCalloutNode(state: EditorState): SyntaxNode | null {
  const tree = syntaxTree(state);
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

function run(doc: string, headPos: number) {
  const { ctx, state } = makeContext(doc, { headPos });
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
  return { handled, lines: c.lines, replaces: c.replaces };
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

  it("resolves the canonical class from a non-default callout type", () => {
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

  it("always renders the fold control, defaulting to expanded", () => {
    const bare = new CalloutHeaderWidget("note", "Title", "", 0).toDOM();
    expect(bare.querySelector(".cm-callout-fold")?.textContent).toBe("▾");

    const collapsed = new CalloutHeaderWidget("note", "Title", "-", 0).toDOM();
    expect(collapsed.querySelector(".cm-callout-fold")?.textContent).toBe("▸");
  });

  it("collapses a marker-less callout when the fold control is clicked", () => {
    const state = EditorState.create({
      doc: "> [!note] Title\n> body",
      extensions: [markdown()],
    });
    const view = new EditorView({ state });
    document.body.appendChild(view.dom);

    const widget = new CalloutHeaderWidget("note", "Title", "", 0);
    const el = widget.toDOM(view);
    el.querySelector<HTMLElement>(".cm-callout-fold")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );

    expect(view.state.doc.line(1).text).toBe("> [!note]- Title");
    view.destroy();
    view.dom.remove();
  });
});
