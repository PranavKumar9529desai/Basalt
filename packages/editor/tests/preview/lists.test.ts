/**
 * Tier 2 — preview handler tests for `src/preview/lists.ts` (`handleListNode`,
 * `ListBulletWidget`, `ListNumberWidget`).
 *
 * Behavior contract (from source; values pinned from real Lezer trees):
 *  - ListItem node: adds `cm-live-list-depth-N` line class (N = 1 + number of
 *    enclosing list ancestors, clamped to 3) to every line it spans, then
 *    returns `false` (continue descending into marks).
 *  - ListMark node: returns `true`. On the ACTIVE line it adds nothing (the raw
 *    marker stays visible). Off the active line it replaces the marker with a
 *    widget: ListBulletWidget for bullets, ListNumberWidget for ordered lists
 *    (the widget shows the authored number and delimiter, e.g. `5.` or `2)`).
 *    The replace range extends +1 to absorb a following space.
 */
import { describe, expect, it } from "vitest";
import type { SyntaxNode } from "@lezer/common";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { ListNumberWidget, handleListNode, handleTaskMarkerNode } from "../../src/preview/lists";
import { deriveRevealContext } from "../../src/preview/reveal-policy";
import { renderModeFacet } from "../../src/preview/render-mode";
import {
  InlineChipWidget,
  TaskCheckboxWidget,
} from "../../src/input/task-list";
import {
  livePreviewField,
  livePreviewPlugin,
  setPreviewFocus,
} from "../../src/preview/live-preview";
import { makeContext, makeCollector, parseMarkdown } from "../_helpers";

function listNodes(
  state: ReturnType<typeof makeContext>["state"],
  names = ["ListItem", "ListMark"],
) {
  // Force the parse to completion. A bare syntaxTree() returns whatever has
  // been parsed so far, so under full-suite load the background parse can be
  // unfinished and the nodes this test indexes into are missing. Same guard as
  // tests/_helpers/parse-markdown.ts.
  const tree =
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
  const out: { name: string; from: number; to: number; node: SyntaxNode }[] =
    [];
  tree.iterate({
    enter(n) {
      if (names.includes(n.name)) {
        out.push({ name: n.name, from: n.from, to: n.to, node: n.node });
      }
    },
  });
  return out;
}

function handle(
  n: { from: number; to: number; name: string; node: SyntaxNode },
  ctx: ReturnType<typeof makeContext>["ctx"],
) {
  const c = makeCollector();
  const handled = handleListNode(
    {
      from: n.from,
      to: n.to,
      type: { name: n.name } as never,
      node: n.node,
    } as never,
    ctx,
    c,
  );
  return {
    handled,
    lines: c.lines,
    marks: c.marks,
    hides: c.hides,
    replaces: c.replaces,
  };
}

function widgetText(widget: unknown): string {
  return (widget as ListNumberWidget).toDOM().textContent ?? "";
}

describe("handleListNode — ListItem", () => {
  it("adds depth-1 lines for a flat bullet list", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 6 });
    const item = listNodes(state, ["ListItem"])[0]; // "- a" item
    const { handled, lines } = handle(item, ctx);
    expect(handled).toBe(false);
    expect(lines).toEqual([{ pos: 0, className: "cm-live-list-depth-1" }]);
  });

  it("adds increasing depth classes for nested items", () => {
    const { ctx, state } = makeContext("- a\n  - b\n    - c", { headPos: 6 });
    const items = listNodes(state, ["ListItem"]);
    // outermost (0) spans all lines -> depth-1 on each; middle -> depth-2; inner -> depth-3
    expect(handle(items[2], ctx).lines).toEqual([
      { pos: 10, className: "cm-live-list-depth-3" },
    ]);
    expect(handle(items[1], ctx).lines).toEqual([
      { pos: 4, className: "cm-live-list-depth-2" },
      { pos: 10, className: "cm-live-list-depth-2" },
    ]);
  });
});

describe("handleListNode — ListMark bullets", () => {
  it("does not decorate the bullet when the selection touches the mark", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 0 });
    const mark = listNodes(state, ["ListMark"])[0];
    const { handled, replaces, marks } = handle(mark, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0);
    expect(marks).toHaveLength(0);
  });

  it("decorates the bullet with cm-live-list-bullet when selection is at the first character of item text", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 2 }); // offset 2 is "a"
    const mark = listNodes(state, ["ListMark"])[0];
    const { handled, replaces, marks } = handle(mark, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0);
    expect(marks).toEqual([
      { from: 0, to: 1, className: "cm-live-list-bullet" },
    ]);
  });

  it("decorates the bullet with cm-live-list-bullet when selection is on another line", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 0 }); // cursor on line 1
    const mark = listNodes(state, ["ListMark"])[1]; // "- b" mark, offset 4..5
    const { handled, replaces, marks } = handle(mark, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0);
    expect(marks).toEqual([
      { from: 4, to: 5, className: "cm-live-list-bullet" },
    ]);
  });

  it("suppresses bullet widget on task list items and conceals the mark when the cursor is not touching it", () => {
    const { ctx, state } = makeContext("- [ ] task 1\n- b", { headPos: 15 }); // cursor on task text
    const mark = listNodes(state, ["ListMark"])[0]; // "- [ ] task 1" mark
    const { handled, replaces, hides, marks } = handle(mark, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0); // NO ListBulletWidget
    expect(marks).toHaveLength(0);
    expect(hides).toEqual([{ from: 0, to: 2 }]);
  });

  it("does not conceal the mark when the cursor is touching it", () => {
    const { ctx, state } = makeContext("- [ ] task 1\n- b", { headPos: 0 }); // cursor at position 0
    const mark = listNodes(state, ["ListMark"])[0];
    const { handled, replaces, hides, marks } = handle(mark, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0);
    expect(marks).toHaveLength(0);
    expect(hides).toHaveLength(0);
  });

  it("keeps a task bullet rendered in a blurred pane (caret on the mark)", () => {
    // The caret touches the mark, but an unfocused pane never reveals source:
    // the checkbox presentation stays.
    const { ctx, state } = makeContext("- [ ] task 1\n- b", {
      headPos: 0,
      focused: false,
    });
    const mark = listNodes(state, ["ListMark"])[0];
    const { hides } = handle(mark, ctx);
    expect(hides).toEqual([{ from: 0, to: 2 }]);
  });
});

describe("handleListNode — ListMark ordered", () => {
  it("replaces off-active-line ordered markers with numbered widgets", () => {
    const { ctx, state } = makeContext("1. a\n2. b\n3. c", { headPos: 0 }); // cursor on line 1
    const marks = listNodes(state, ["ListMark"]);
    const second = handle(marks[1], ctx); // "2."
    expect(second.replaces).toHaveLength(1);
    expect(second.replaces[0].from).toBe(5);
    expect(second.replaces[0].to).toBe(8);
    expect(second.replaces[0].widget).toBeInstanceOf(ListNumberWidget);

    const third = handle(marks[2], ctx); // "3."
    expect(third.replaces[0].widget).toBeInstanceOf(ListNumberWidget);
    expect(third.replaces[0].from).toBe(10);
    expect(third.replaces[0].to).toBe(13);
  });

  it("renders the authored start number, not the sibling position", () => {
    const { ctx, state } = makeContext("5. alpha\n6. beta", { headPos: 16 });
    const marks = listNodes(state, ["ListMark"]);
    expect(widgetText(handle(marks[0], ctx).replaces[0].widget)).toBe("5.");
    expect(widgetText(handle(marks[1], ctx).replaces[0].widget)).toBe("6.");
  });

  it("renders the authored parenthesis delimiter", () => {
    const { ctx, state } = makeContext("1) alpha\n2) beta", { headPos: 16 });
    const marks = listNodes(state, ["ListMark"]);
    expect(widgetText(handle(marks[0], ctx).replaces[0].widget)).toBe("1)");
    expect(widgetText(handle(marks[1], ctx).replaces[0].widget)).toBe("2)");
  });

  it("falls back to a fresh widget for numbers beyond the cache", () => {
    const { ctx, state } = makeContext("99. alpha\n100. beta", { headPos: 18 });
    const marks = listNodes(state, ["ListMark"]);
    expect(widgetText(handle(marks[0], ctx).replaces[0].widget)).toBe("99.");
    expect(widgetText(handle(marks[1], ctx).replaces[0].widget)).toBe("100.");
  });

  it("replaces the first ordered marker with the authored number widget", () => {
    // The widget label is asserted in the tests above; here we pin the
    // replace ranges the walker emits.
    const { ctx, state } = makeContext("1. a\n2. b", { headPos: 6 }); // cursor on line 2
    const marks = listNodes(state, ["ListMark"]);
    // line 1 marker is off-active-line -> replaced
    const first = handle(marks[0], ctx);
    expect(first.replaces[0].widget).toBeInstanceOf(ListNumberWidget);
    expect(first.replaces[0].from).toBe(0);
    expect(first.replaces[0].to).toBe(3);
  });
});

describe("ListNumberWidget", () => {
  it("renders the number followed by its delimiter", () => {
    expect(widgetText(new ListNumberWidget(5))).toBe("5.");
    expect(widgetText(new ListNumberWidget(5, ")"))).toBe("5)");
  });

  it("equates only when number and delimiter both match", () => {
    expect(new ListNumberWidget(1, ".").eq(new ListNumberWidget(1, "."))).toBe(
      true,
    );
    expect(new ListNumberWidget(1, ")").eq(new ListNumberWidget(1, ")"))).toBe(
      true,
    );
    expect(new ListNumberWidget(1, ".").eq(new ListNumberWidget(2, "."))).toBe(
      false,
    );
    expect(new ListNumberWidget(1, ".").eq(new ListNumberWidget(1, ")"))).toBe(
      false,
    );
  });
});

describe("handleListNode — reveal policy", () => {
  it("reveals a marker touched by any cursor in a multi-cursor selection", () => {
    const { ctx, state } = makeContext("- a\n- b", {
      headPos: 0,
      extensions: [EditorState.allowMultipleSelections.of(true)],
    });
    const multi = state.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(0),
        EditorSelection.cursor(4),
      ]),
    }).state;
    const mark = listNodes(state, ["ListMark"])[1]; // "- b" mark 4..5
    const out = handle(mark, { ...ctx, state: multi });
    expect(out.handled).toBe(true);
    expect(out.marks).toHaveLength(0);
    expect(out.replaces).toHaveLength(0);
  });

  it("reveals an ordered marker at the caret and re-renders its widget when the caret leaves", () => {
    const { ctx, state } = makeContext("5. alpha\n6. beta", { headPos: 0 });
    const mark = listNodes(state, ["ListMark"])[0]; // "5."

    const revealed = handle(mark, ctx);
    expect(revealed.handled).toBe(true);
    expect(revealed.replaces).toHaveLength(0);

    const moved = state.update({
      selection: EditorSelection.cursor(state.doc.length),
    }).state;
    const rendered = handle(mark, {
      ...ctx,
      state: moved,
      headPos: moved.doc.length,
    });
    expect(rendered.handled).toBe(true);
    expect(rendered.replaces).toHaveLength(1);
    expect(widgetText(rendered.replaces[0].widget)).toBe("5.");
  });

  it("keeps the ordered number widget during a non-empty drag selection (ADR-0142)", () => {
    const { ctx, state } = makeContext("1. a\n2. b", { headPos: 8 });
    const dragged = state.update({
      selection: EditorSelection.range(0, state.doc.length),
    }).state;
    const mark = listNodes(state, ["ListMark"])[1]; // "2."
    const out = handle(mark, { ...ctx, state: dragged, headPos: 8 });
    expect(out.handled).toBe(true);
    expect(out.replaces).toHaveLength(1);
    expect(out.replaces[0].widget).toBeInstanceOf(ListNumberWidget);
  });

  it("keeps the bullet rendered during a non-empty drag selection (ADR-0142)", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 6 });
    const dragged = state.update({
      selection: EditorSelection.range(0, state.doc.length),
    }).state;
    const mark = listNodes(state, ["ListMark"])[0];
    const out = handle(mark, { ...ctx, state: dragged, headPos: 6 });
    expect(out.marks).toEqual([
      { from: 0, to: 1, className: "cm-live-list-bullet" },
    ]);
    expect(out.hides).toHaveLength(0);
  });

  it("reveals a marker overlapped by an active search hit", () => {
    const { ctx, state } = makeContext("- a\n- b", { headPos: 0 });
    const mark = listNodes(state, ["ListMark"])[1]; // "- b" mark 4..5
    const reveal = {
      ...deriveRevealContext(state, { hasFocus: true }),
      searchHighlightRanges: [{ from: mark.from, to: mark.to }],
    };
    const out = handle(mark, { ...ctx, reveal } as typeof ctx);
    expect(out.handled).toBe(true);
    expect(out.marks).toHaveLength(0);
    expect(out.replaces).toHaveLength(0);
  });
});

describe("handleListNode — non-list node", () => {
  it("returns false for a Paragraph node", () => {
    const { ctx } = makeContext("plain");
    const c = makeCollector();
    const handled = handleListNode(
      { from: 0, to: 5, type: { name: "Paragraph" } as never } as never,
      ctx,
      c,
    );
    expect(handled).toBe(false);
    expect(c.lines).toHaveLength(0);
    expect(c.replaces).toHaveLength(0);
  });
});

function handleTaskMarker(
  n: { from: number; to: number; name: string; node: SyntaxNode },
  ctx: ReturnType<typeof makeContext>["ctx"],
) {
  const c = makeCollector();
  const handled = handleTaskMarkerNode(
    {
      from: n.from,
      to: n.to,
      type: { name: n.name } as never,
      node: n.node,
    } as never,
    ctx,
    c,
  );
  return {
    handled,
    marks: c.marks,
    replaces: c.replaces,
    points: c.points,
  };
}

describe("handleTaskMarkerNode", () => {
  it("replaces the marker with the checkbox widget when the caret is elsewhere", () => {
    const { ctx, state } = makeContext("- [ ] task", { headPos: 0 });
    const marker = listNodes(state, ["TaskMarker"])[0];
    const { handled, replaces, marks } = handleTaskMarker(marker, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(1);
    expect(replaces[0].from).toBe(2);
    expect(replaces[0].to).toBe(5);
    expect(replaces[0].widget).toBeInstanceOf(TaskCheckboxWidget);
    expect(marks).toHaveLength(0);
  });

  it("reveals the raw marker while a focused caret touches it", () => {
    const { ctx, state } = makeContext("- [ ] task", { headPos: 3 });
    const marker = listNodes(state, ["TaskMarker"])[0];
    const { handled, replaces } = handleTaskMarker(marker, ctx);
    expect(handled).toBe(true);
    expect(replaces).toHaveLength(0);
  });

  it("keeps the checkbox in reading mode even with the caret on the marker", () => {
    const { ctx, state } = makeContext("- [ ] task", {
      headPos: 3,
      extensions: [renderModeFacet.of("reading")],
    });
    const marker = listNodes(state, ["TaskMarker"])[0];
    expect(handleTaskMarker(marker, ctx).replaces).toHaveLength(1);
  });

  it("reveals the marker for an active search hit", () => {
    const { ctx, state } = makeContext("- [x] task", { headPos: 0 });
    const marker = listNodes(state, ["TaskMarker"])[0];
    const reveal = {
      ...deriveRevealContext(state, { hasFocus: true }),
      searchHighlightRanges: [{ from: marker.from, to: marker.to }],
    };
    expect(
      handleTaskMarker(marker, { ...ctx, reveal } as typeof ctx).replaces,
    ).toHaveLength(0);
  });

  it("marks done and cancelled tasks struck-through to the end of the line", () => {
    for (const char of ["x", "-"]) {
      const doc = `- [${char}] task`;
      const { ctx, state } = makeContext(doc, { headPos: 0 });
      const marker = listNodes(state, ["TaskMarker"])[0];
      const { marks } = handleTaskMarker(marker, ctx);
      expect(marks).toContainEqual({
        from: 5,
        to: doc.length,
        className: "cm-task-done",
      });
    }
  });

  it("adds the signifier chip run at the end of the line", () => {
    const doc = "- [ ] task 📅 2024-01-07 #tag";
    const { ctx, state } = makeContext(doc, { headPos: 0 });
    const marker = listNodes(state, ["TaskMarker"])[0];
    const { points } = handleTaskMarker(marker, ctx);
    expect(points).toHaveLength(1);
    expect(points[0].pos).toBe(doc.length);
    expect(points[0].block).toBe(false);
    expect(points[0].widget).toBeInstanceOf(InlineChipWidget);
  });

  it("keeps the block set referentially stable on vertical caret moves away from task markers", () => {
    // Two task lines with signifier chips: both the checkbox replace and the
    // chip point used to be line-granular, so every Up/Down rebuilt the block
    // set even at column 20, far from `[ ]`.
    const doc =
      "- [ ] first task 📅 2024-01-07\n- [ ] second task 📅 2024-01-07";
    const secondLine = doc.indexOf("\n") + 1;
    const { state } = parseMarkdown(doc, {
      extensions: [livePreviewPlugin],
      selection: 20,
    });
    const focused = state.update({ effects: setPreviewFocus.of(true) }).state;
    const before = focused.field(livePreviewField).blockDecorations;

    const moved = focused.update({
      selection: { anchor: secondLine + 20 },
    }).state;
    expect(moved.field(livePreviewField).blockDecorations).toBe(before);
    expect(moved.field(livePreviewField).rebuilt).toBe(false);

    // Entering the marker span is still a reveal boundary.
    const inside = moved.update({
      selection: { anchor: secondLine + 3 },
    }).state;
    expect(inside.field(livePreviewField).blockDecorations).not.toBe(before);
  });

  it("skips widget construction in the inline tier but keeps marks and reveal spans", () => {
    const doc = "- [x] task 📅 2024-01-07";
    const { ctx, state } = makeContext(doc, { headPos: 0 });
    const marker = listNodes(state, ["TaskMarker"])[0];
    const spans: { from: number; to: number; reveal: string }[] = [];
    const collector = Object.assign(makeCollector(), {
      inlineOnly: true,
      addRevealSpan: (from: number, to: number, reveal: string) =>
        spans.push({ from, to, reveal }),
    });

    handleTaskMarkerNode(
      {
        from: marker.from,
        to: marker.to,
        type: { name: marker.name } as never,
        node: marker.node,
      } as never,
      ctx,
      collector,
    );

    // No checkbox replace, no chip point: the block tier owns those.
    expect(collector.replaces).toHaveLength(0);
    expect(collector.points).toHaveLength(0);
    // The inline tier still owns the strikethrough and the reveal span.
    expect(collector.marks).toContainEqual({
      from: 5,
      to: doc.length,
      className: "cm-task-done",
    });
    expect(spans).toEqual([
      { from: marker.from, to: marker.to, reveal: "caret" },
    ]);
  });
});
