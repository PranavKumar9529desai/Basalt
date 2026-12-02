/**
 * Live-preview concealment contract.
 *
 * Markdown syntax is concealed with a widget-less `Decoration.replace`: the
 * text leaves the DOM and CodeMirror knows the positions are gone. Each
 * concealed range is also atomic, so cursor motion steps over it instead of
 * landing inside text with no geometry. Reveal is focus-gated — a blurred pane
 * keeps the rendered presentation (Obsidian's `hasFocus ? ranges : []`), which
 * is the same gate the block-widget caret reveal already enforces.
 *
 * The alternative (`Decoration.mark` + `display: none`) is what these tests
 * guard against: it leaves the concealed text in the DOM with no defined
 * geometry.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "../../src/editor";
import { testMarkdownFixture } from "../_helpers";
import { forceCompleteParse } from "../_helpers/force-complete-parse";

const mounted: EditorView[] = [];

function mount(doc: string, selection = 0): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: selection },
      extensions: [
        createEditorExtensions({
          onFetchLinks: async () => [],
          onFetchTags: async () => [],
          onOpenLink: () => {},
        }),
      ],
    }),
    parent,
  });
  forceCompleteParse(view);
  mounted.push(view);
  return view;
}

afterEach(() => {
  for (const view of mounted.splice(0)) {
    const parent = view.dom.parentElement;
    view.destroy();
    parent?.remove();
  }
});

describe("concealment is a widget-less replace", () => {
  it("emits both delimiters of an off-caret span as atomic replaces", () => {
    // "**bold**" — the caret sits on the next line, so both `**` pairs are
    // syntax the reader does not need.
    const doc = "**bold**\nplain";
    const { report } = testMarkdownFixture(doc, { selection: doc.length });
    expect(report).toHaveHide(0, 2);
    expect(report).toHaveHide(6, 8);
    expect(report).toHaveAtomic(0, 2);
    expect(report).toHaveAtomic(6, 8);
  });

  it("never emits overlapping replace ranges for a quoted fence", () => {
    // `> ` belongs to the container on every line: the QuoteMark conceals it on
    // the opening line, the code chrome on the closing one, and the fence
    // replaces start after it. Two replaces over one range would render a
    // broken line.
    const doc = "> ```js\n> const a = 1;\n> ```\n\nafter";
    const { report } = testMarkdownFixture(doc, { selection: doc.length });
    const replaces = [...report.replaces].sort(
      (a, b) => a.from - b.from || a.to - b.to,
    );
    for (let i = 1; i < replaces.length; i += 1) {
      expect(replaces[i].from).toBeGreaterThanOrEqual(replaces[i - 1].to);
    }
    expect(replaces.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: 0, to: 2 }, // `> ` on the opening line (QuoteMark)
      { from: 2, to: 7 }, // the fence text
      { from: 7, to: 7 }, // CodeFlairWidget anchor (zero-width point)
      { from: 8, to: 10 }, // `> ` on the body line
      { from: 23, to: 25 }, // `> ` on the closing line
      { from: 25, to: 28 }, // the closing fence text
    ]);
  });
});

describe("blurred pane (hasFocus: false) keeps the rendered presentation", () => {
  it("conceals the heading marker with the caret on the heading", () => {
    const { report } = testMarkdownFixture("# Heading", {
      selection: 3,
      focused: false,
    });
    expect(report).toHaveHide(0, 2);
    expect(report).toHaveNoMark(0, 2, "cm-live-block-mark");
  });

  it("conceals an inline delimiter span with the caret inside it", () => {
    const { report } = testMarkdownFixture("**bold** text", {
      selection: 4,
      focused: false,
    });
    expect(report).toHaveHide(0, 2);
    expect(report).toHaveHide(6, 8);
    expect(report).toHaveNoMark(0, 2, "cm-live-inline-mark");
  });

  it("conceals a task bullet with the caret on the mark", () => {
    const { report } = testMarkdownFixture("- [ ] task", {
      selection: 0,
      focused: false,
    });
    expect(report).toHaveHide(0, 2);
  });
});

describe("focused pane reveals the caret's line", () => {
  it("mutes the heading marker instead of concealing it", () => {
    const { report } = testMarkdownFixture("# Heading", { selection: 3 });
    expect(report).toHaveMark(0, 2, "cm-live-block-mark");
    expect(report.replaces.some((replace) => replace.hidden)).toBe(false);
  });

  it("reveals inline delimiters whose span holds the caret", () => {
    const { report } = testMarkdownFixture("**bold** text", { selection: 4 });
    expect(report).toHaveMark(0, 2, "cm-live-inline-mark");
    expect(report).toHaveMark(6, 8, "cm-live-inline-mark");
    expect(report.replaces.some((replace) => replace.hidden)).toBe(false);
  });

  it("leaves a task bullet as raw source when the caret touches the mark", () => {
    const { report } = testMarkdownFixture("- [ ] task", { selection: 0 });
    expect(report.replaces.some((replace) => replace.hidden)).toBe(false);
  });
});

describe("concealed fence lines keep the copy payload", () => {
  it("renders no fence text while the flair still copies the fence body", async () => {
    const doc = "before\n```js\nconst answer = 42;\n```\nafter";
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const view = mount(doc);
    const lines = Array.from(
      view.contentDOM.querySelectorAll<HTMLElement>(".cm-line"),
    );
    // Opening and closing fence lines are replaced: their text is not in the
    // DOM at all (a mark + display:none would leave it in textContent).
    const fenceLines = lines.filter((line) =>
      line.classList.contains("cm-live-code-begin") ||
      line.classList.contains("cm-live-code-end"),
    );
    expect(fenceLines).toHaveLength(2);
    // The lines keep only their widget chrome (flair label, fold affordance);
    // no fence characters survive.
    for (const line of fenceLines) {
      expect(line.textContent ?? "").not.toContain("`");
    }
    expect(view.contentDOM.textContent ?? "").not.toContain("```");

    // The flair resolves the fence from the document text, not from the now
    // empty fence line, so the copy payload is complete.
    const flair = view.contentDOM.querySelector<HTMLElement>(".cm-code-flair");
    expect(flair).not.toBeNull();
    flair!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("const answer = 42;");
    });
  });
});
