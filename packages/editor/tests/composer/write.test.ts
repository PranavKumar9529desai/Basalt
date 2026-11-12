import { describe, expect, it } from "vitest";
import { history, undo } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { applyWrite, type ComposerWriteSpec } from "../../src/composer/write";

// jsdom lacks Range layout; CodeMirror's measure pass calls getClientRects.
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

function createView(
  doc: string,
  extensions: Extension[] = [],
  pos = doc.length,
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: pos },
      extensions,
    }),
  });
}

function write(doc: string, spec: ComposerWriteSpec, pos = doc.length) {
  const view = createView(doc, [], pos);
  const result = applyWrite(view, spec);
  return {
    result,
    view,
    doc: view.state.doc.toString(),
    caret: view.state.selection.main.head,
  };
}

describe("applyWrite keep-caret", () => {
  it("moves a caret sitting at the append point after the inserted text", () => {
    const out = write("task", {
      changes: [{ from: 4, to: 4, insert: " 📅2026-11-12" }],
      selection: "keep-caret",
    });
    expect(out.doc).toBe("task 📅2026-11-12");
    expect(out.caret).toBe(out.doc.length);
  });

  it("leaves a caret earlier on the line where the user is typing", () => {
    const out = write(
      "- [ ] Ship",
      {
        changes: [{ from: 10, to: 10, insert: " 📅2026-11-12" }],
        selection: "keep-caret",
      },
      6,
    );
    expect(out.doc).toBe("- [ ] Ship 📅2026-11-12");
    expect(out.caret).toBe(6);
  });
});

describe("applyWrite postfix resolution", () => {
  it("adds ]] when the doc has no closing brackets", () => {
    const out = write("See [[No", {
      changes: [{ from: 6, to: 8, insert: "Note" }],
      selection: "after-last",
      postfix: "close-brackets",
    });
    expect(out.result).toBe(true);
    expect(out.doc).toBe("See [[Note]]");
    expect(out.caret).toBe(12);
  });

  it("does not duplicate ]] and lands after the existing brackets", () => {
    const out = write("See [[No]]", {
      changes: [{ from: 6, to: 8, insert: "Note" }],
      selection: "after-last",
      postfix: "close-brackets",
    });
    expect(out.doc).toBe("See [[Note]]");
    expect(out.caret).toBe(12);
  });

  it.each([
    ["tag", "task ", 5],
    ["tag x", "task x", 4],
    ["tag,", "task,", 4],
    ["tag.", "task.", 4],
    ["tag)", "task)", 4],
    ["tag;", "task;", 4],
    ["tag\nnext", "task\nnext", 4],
  ])("space postfix on %j", (doc, expected, caret) => {
    const out = write(doc, {
      changes: [{ from: 0, to: 3, insert: "task" }],
      selection: "after-last",
      postfix: "space",
    });
    expect(out.doc).toBe(expected);
    expect(out.caret).toBe(caret);
  });

  it("none leaves the document untouched apart from the change", () => {
    const out = write("tag", {
      changes: [{ from: 0, to: 3, insert: "task" }],
      selection: "after-last",
      postfix: "none",
    });
    expect(out.doc).toBe("task");
    expect(out.caret).toBe(4);
  });
});

describe("applyWrite expect guard", () => {
  it("writes nothing and returns false on a stale range", () => {
    const view = createView("abc");
    const ok = applyWrite(view, {
      changes: [{ from: 0, to: 3, insert: "x", expect: "abd" }],
      selection: "after-last",
    });
    expect(ok).toBe(false);
    expect(view.state.doc.toString()).toBe("abc");
  });

  it("writes when the range still matches", () => {
    const view = createView("abc");
    const ok = applyWrite(view, {
      changes: [{ from: 0, to: 3, insert: "x", expect: "abc" }],
      selection: "after-last",
    });
    expect(ok).toBe(true);
    expect(view.state.doc.toString()).toBe("x");
  });

  it("returns false for out-of-bounds ranges", () => {
    const view = createView("abc");
    expect(
      applyWrite(view, {
        changes: [{ from: 2, to: 9, insert: "x" }],
        selection: "after-last",
      }),
    ).toBe(false);
    expect(view.state.doc.toString()).toBe("abc");
  });

  it("returns false for overlapping ranges instead of throwing", () => {
    const view = createView("abcdef");
    expect(
      applyWrite(view, {
        changes: [
          { from: 0, to: 3, insert: "x" },
          { from: 2, to: 4, insert: "y" },
        ],
        selection: "after-last",
      }),
    ).toBe(false);
    expect(view.state.doc.toString()).toBe("abcdef");
  });
});

describe("applyWrite transaction", () => {
  it("is a single undo step", () => {
    const view = createView("tag", [history()]);
    applyWrite(view, {
      changes: [{ from: 0, to: 3, insert: "task" }],
      selection: "after-last",
      postfix: "space",
    });
    expect(view.state.doc.toString()).toBe("task ");
    undo(view);
    expect(view.state.doc.toString()).toBe("tag");
  });

  it("honours an explicit anchor", () => {
    const view = createView("tag");
    applyWrite(view, {
      changes: [{ from: 0, to: 3, insert: "task" }],
      selection: { anchor: 1 },
      postfix: "space",
    });
    expect(view.state.doc.toString()).toBe("task ");
    expect(view.state.selection.main.head).toBe(1);
  });
});
