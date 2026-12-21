import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsExtensions,
} from "../../src/editor-settings";
import {
  outlinerKeymap,
  hasTaskInSelection,
  toggleTaskCheckbox,
} from "../../src/input/outliner-keymap";
import {
  buildKeymapEditor as buildEditor,
  destroyKeymapEditor,
  dispatchKeyEvent as dispatchKey,
} from "../_helpers/keymap-harness";

/**
 * Records every `ensureSyntaxTree` bound requested anywhere in this file's
 * module graph. The outliner contract is that its commands only parse what
 * they touch, so a large-document run can assert no full-document request
 * without timing anything.
 */
const ensureRequests = vi.hoisted(() => [] as number[]);

vi.mock("@codemirror/language", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@codemirror/language")>();
  return {
    ...actual,
    ensureSyntaxTree: (
      state: EditorState,
      upto: number,
      timeout?: number,
    ): ReturnType<typeof actual.ensureSyntaxTree> => {
      ensureRequests.push(upto);
      return actual.ensureSyntaxTree(state, upto, timeout);
    },
  };
});

const rawViews: EditorView[] = [];

/** Minimal real view for the parse-cost test: language, settings and the
 * outliner keymap, without the full editor stack. */
function buildRawView(doc: string, anchor: number): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(anchor),
      extensions: [
        markdown({ base: markdownLanguage }),
        editorSettingsExtensions(DEFAULT_EDITOR_SETTINGS),
        keymap.of(outlinerKeymap),
      ],
    }),
    parent,
  });
  rawViews.push(view);
  return view;
}

afterEach(() => {
  destroyKeymapEditor();
  for (const view of rawViews.splice(0)) view.destroy();
  ensureRequests.length = 0;
});

describe("Outliner keymap (list subtree operations)", () => {
  describe("configured indent unit", () => {
    it.each([
      ["two spaces", { tabSize: "2" }, "  "],
      ["four spaces", { tabSize: "4" }, "    "],
      ["a tab", { tabSize: "tab" }, "\t"],
    ] as const)("indents and dedents with %s", (_label, settings, unit) => {
      const { view } = buildEditor("- a", 1, settings);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe(`${unit}- a`);
      expect(view.state.selection.main.head).toBe(1 + unit.length);

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("- a");
      expect(view.state.selection.main.head).toBe(1);
    });

    it("keeps a dedent to one configured level", () => {
      const { view } = buildEditor("    - a", 5, { tabSize: "2" });
      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("  - a");
    });
  });

  describe("selection preservation", () => {
    it("keeps the caret at its relative offset after Tab and Shift-Tab", () => {
      const { view } = buildEditor("- a", 3); // end of the item text
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a");
      expect(view.state.selection.main.head).toBe(5);

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("- a");
      expect(view.state.selection.main.head).toBe(3);
    });

    it("maps a selection inside one item instead of collapsing it", () => {
      const { view } = buildEditor("- a", { anchor: 2, head: 3 });
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a");
      expect(view.state.selection.main.from).toBe(4);
      expect(view.state.selection.main.to).toBe(5);
    });
  });

  describe("subtree indent and dedent", () => {
    it("indents a list item and its subtree on Tab", () => {
      const { view } = buildEditor("- a\n  - b\n- c", 2);
      const prevented = dispatchKey(view, "Tab");
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("  - a\n    - b\n- c");
    });

    it("dedents the item and its subtree on Shift-Tab; indent then dedent round-trips", () => {
      const doc = "- a\n  - b\n- c";
      const { view } = buildEditor(doc, 2);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a\n    - b\n- c");

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("indents ordered items enough to nest with a four-space unit", () => {
      const { view } = buildEditor("1. a\n2. b", 5, { tabSize: "4" }); // start of "2. b"
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("1. a\n    2. b");
    });

    it("includes blank lines only when a deeper line follows", () => {
      const { view } = buildEditor("- a\n\n  para\n- b", 2);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a\n\n    para\n- b");
    });
  });

  describe("multi-line and multi-cursor", () => {
    it("indents every line of a multi-line selection and preserves it", () => {
      const { view } = buildEditor("- a\n- b\n- c", { anchor: 0, head: 7 });
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a\n  - b\n- c");
      expect(view.state.selection.main.from).toBe(2);
      expect(view.state.selection.main.to).toBe(11);

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("- a\n- b\n- c");
      expect(view.state.selection.main.from).toBe(0);
      expect(view.state.selection.main.to).toBe(7);
    });

    it("indents all cursor items and preserves every range", () => {
      const selection = EditorSelection.create([
        EditorSelection.cursor(2),
        EditorSelection.cursor(6),
      ]);
      const { view } = buildEditor("- a\n- b", selection);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("  - a\n  - b");
      expect(view.state.selection.ranges.map((r) => r.head)).toEqual([4, 10]);

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("- a\n- b");
      expect(view.state.selection.ranges.map((r) => r.head)).toEqual([2, 6]);
    });

    it("declines a multi-line selection with no list item", () => {
      const { view } = buildEditor("alpha\nbeta", { anchor: 0, head: 10 });
      const prevented = dispatchKey(view, "Tab");
      // indentWithTab still handles it; the outliner itself does not double-indent
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("  alpha\n  beta");
    });
  });

  describe("blockquotes", () => {
    it("round-trips > - a through Tab and Shift-Tab", () => {
      const { view } = buildEditor("> - a", 4);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe(">   - a");
      expect(view.state.selection.main.head).toBe(6);

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("> - a");
      expect(view.state.selection.main.head).toBe(4);
    });

    it("round-trips a nested quote without stripping > markers", () => {
      const { view } = buildEditor("> > - a", 6);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("> >   - a");
      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe("> > - a");
    });

    it("indents a quoted subtree across a quote-only blank line", () => {
      const doc = "> - a\n>\n>   - child";
      const { view } = buildEditor(doc, 4);
      const prevented = dispatchKey(view, "Tab");
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe(">   - a\n>\n>     - child");

      dispatchKey(view, "Tab", { shift: true });
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("moves an item down across a quote-only blank line", () => {
      const doc = "> - a\n>\n> - b";
      const { view } = buildEditor(doc, 4);
      const prevented = dispatchKey(view, "ArrowDown", { alt: true });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("> - b\n>\n> - a");
    });

    it("moves an item up across a quote-only blank line", () => {
      const doc = "> - a\n>\n> - b";
      const { view } = buildEditor(doc, 10);
      const prevented = dispatchKey(view, "ArrowUp", { alt: true });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("> - b\n>\n> - a");
    });
  });

  describe("code blocks", () => {
    it("keeps default Tab indentation inside fenced code blocks", () => {
      const { view } = buildEditor("```\n- a\n```", 5);
      dispatchKey(view, "Tab");
      expect(view.state.doc.toString()).toBe("```\n  - a\n```");
    });

    it("declines inside a fence nested under a list item", () => {
      const doc = "- item\n  ```\n  - nested\n  ```\n- tail";
      const { view } = buildEditor(doc, doc.indexOf("nested"));
      dispatchKey(view, "Tab");
      // code indentation (indentWithTab), not a list subtree indent
      expect(view.state.doc.toString()).toBe(
        "- item\n  ```\n    - nested\n  ```\n- tail",
      );
    });
  });

  describe("protected block resolution", () => {
    it("does not see a task inside a fence nested under a list item", () => {
      const doc = "- item\n  ```\n  - [ ] nested\n  ```\n- tail";
      const { view } = buildEditor(doc, doc.indexOf("[ ]") + 1);
      expect(toggleTaskCheckbox(view)).toBe(false);
      expect(hasTaskInSelection(view.state)).toBe(false);
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("does not see a task inside a quoted fence", () => {
      const doc = "> ```\n> - [ ] a\n> ```";
      const { view } = buildEditor(doc, doc.indexOf("[ ]") + 1);
      expect(toggleTaskCheckbox(view)).toBe(false);
      expect(hasTaskInSelection(view.state)).toBe(false);
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("does not see a task inside a table row", () => {
      const doc = "h | h\n-- | --\n2. [ ] a | b";
      const { view } = buildEditor(doc, doc.indexOf("[ ]") + 1);
      expect(hasTaskInSelection(view.state)).toBe(false);
    });

    it("does not see a task inside an indented code block", () => {
      const doc = "    - [ ] a";
      const { view } = buildEditor(doc, 6);
      expect(hasTaskInSelection(view.state)).toBe(false);
    });
  });

  describe("parse cost", () => {
    it("does not request a full-document parse on a large document", () => {
      const lineCount = 6000;
      const doc = Array.from(
        { length: lineCount },
        (_, i) => `- item ${i}`,
      ).join("\n");
      const view = buildRawView(doc, 4);
      ensureRequests.length = 0;

      expect(dispatchKey(view, "Tab")).toBe(true);
      expect(view.state.doc.line(1).text).toBe("  - item 0");
      expect(dispatchKey(view, "Tab", { shift: true })).toBe(true);
      expect(view.state.doc.line(1).text).toBe("- item 0");

      expect(ensureRequests.filter((upto) => upto >= doc.length)).toEqual([]);
    });
  });

  describe("moving items", () => {
    it("moves an item with its subtree past its previous sibling on Mod-Shift-ArrowUp", () => {
      const { view } = buildEditor("- a\n  - a1\n- b", 13); // on "- b"
      const prevented = dispatchKey(view, "ArrowUp", {
        ctrl: true,
        shift: true,
      });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("- b\n- a\n  - a1");
      // cursor rides along: 'b' keeps its character of the moved item
      expect(view.state.selection.main.head).toBe(2);
    });

    it("move up then down round-trips the document", () => {
      const doc = "- a\n- b\n- c";
      const { view } = buildEditor(doc, 6); // on "- b"
      dispatchKey(view, "ArrowUp", { ctrl: true, shift: true });
      expect(view.state.doc.toString()).toBe("- b\n- a\n- c");

      dispatchKey(view, "ArrowDown", { ctrl: true, shift: true });
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("moves an item with Alt-ArrowUp/Down like Mod-Shift-Arrow", () => {
      const doc = "- a\n- b";
      const { view } = buildEditor(doc, 4); // on "- b"
      const prevented = dispatchKey(view, "ArrowUp", { alt: true });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("- b\n- a");

      dispatchKey(view, "ArrowDown", { alt: true });
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("moves an item down past its next sibling with its subtree", () => {
      const doc = "- a\n  - a1\n- b";
      const { view } = buildEditor(doc, 2); // on "- a"
      dispatchKey(view, "ArrowDown", { alt: true });
      expect(view.state.doc.toString()).toBe("- b\n- a\n  - a1");
    });

    it("does not move an item past the first sibling", () => {
      const doc = "- a\n- b";
      const { view } = buildEditor(doc, 2);
      const prevented = dispatchKey(view, "ArrowUp", {
        ctrl: true,
        shift: true,
      });
      expect(prevented).toBe(false);
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("does not move an item off-list", () => {
      const doc = "plain text";
      const { view } = buildEditor(doc, 4);
      const prevented = dispatchKey(view, "ArrowDown", {
        ctrl: true,
        shift: true,
      });
      expect(prevented).toBe(false);
      expect(view.state.doc.toString()).toBe(doc);
    });

    it("moves multiple selected sibling items together past a sibling", () => {
      const doc = "- a\n- b\n- c\n- d";
      const { view } = buildEditor(doc, 4);
      view.dispatch({ selection: { anchor: 4, head: 11 } });
      const prevented = dispatchKey(view, "ArrowUp", { alt: true });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("- b\n- c\n- a\n- d");
      expect(view.state.selection.main.from).toBe(0);
      expect(view.state.selection.main.to).toBe(7);
    });
  });

  describe("task checkbox toggle (Mod-Enter)", () => {
    it("flips a task checkbox on Mod-Enter and flips back", () => {
      const { view } = buildEditor("- [ ] a", 6);
      const prevented = dispatchKey(view, "Enter", { ctrl: true });
      expect(prevented).toBe(true);
      expect(view.state.doc.toString()).toBe("- [x] a");

      dispatchKey(view, "Enter", { ctrl: true });
      expect(view.state.doc.toString()).toBe("- [ ] a");
    });

    it("treats any non-finished checkbox char as unchecked and toggles to x", () => {
      const { view } = buildEditor("- [/] wip", 6);
      dispatchKey(view, "Enter", { ctrl: true });
      expect(view.state.doc.toString()).toBe("- [x] wip");
    });

    it("toggles an ordered task checkbox", () => {
      const { view } = buildEditor("1. [ ] a", 6);
      expect(toggleTaskCheckbox(view)).toBe(true);
      expect(view.state.doc.toString()).toBe("1. [x] a");
    });

    it("reports a task in the selection outside code", () => {
      const { view } = buildEditor("- [ ] a", 4);
      expect(hasTaskInSelection(view.state)).toBe(true);
    });

    it("clears done and cancelled statuses", () => {
      const { view } = buildEditor(
        "- [x] done\n- [-] cancelled\n- [X] done",
        0,
      );
      view.dispatch({
        selection: { anchor: 0, head: view.state.doc.length },
      });
      dispatchKey(view, "Enter", { ctrl: true });
      expect(view.state.doc.toString()).toBe(
        "- [ ] done\n- [ ] cancelled\n- [ ] done",
      );
    });

    it("toggles every task in a multi-line selection and leaves other lines", () => {
      const doc = "- [ ] a\n- [x] b\n- plain";
      const { view } = buildEditor(doc, { anchor: 0, head: doc.length });
      dispatchKey(view, "Enter", { ctrl: true });
      expect(view.state.doc.toString()).toBe("- [x] a\n- [ ] b\n- plain");
    });

    it("falls through to the default Mod-Enter for non-task list items", () => {
      const { view } = buildEditor("- item", 6);
      const prevented = dispatchKey(view, "Enter", { ctrl: true });
      expect(prevented).toBe(true);
      // default Mod-Enter (insertBlankLine) runs — no checkbox added
      expect(view.state.doc.toString()).not.toContain("[");
    });
  });
});
