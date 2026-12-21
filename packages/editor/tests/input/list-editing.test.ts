import { afterEach, describe, expect, it } from "vitest";
import { indentUnit } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  listContinueEnter,
  listEditingKeymap,
  listShiftEnter,
  listSmartBackspace,
  listSmartHome,
  listSmartHomeSelect,
} from "../../src/input/list-editing";
import { TASK_SIGNIFIER_SCHEMA } from "../../src/input/task-signifier-schema";
import {
  createEditorState,
  dispatchKeyEvent,
  ensureCompleteParse,
} from "../_helpers";

const TASK_CHARS = TASK_SIGNIFIER_SCHEMA.statuses.flatMap((row) => row.chars);

let activeView: EditorView | null = null;

afterEach(() => {
  activeView?.destroy();
  activeView = null;
  document.body.innerHTML = "";
});

type SelectionInput =
  | EditorSelection
  | number
  | { anchor: number; head?: number }
  | readonly number[];

function toSelection(selection: SelectionInput): EditorSelection {
  if (selection instanceof EditorSelection) return selection;
  if (typeof selection === "number") return EditorSelection.cursor(selection);
  if (Array.isArray(selection)) {
    return EditorSelection.create(
      selection.map((pos) => EditorSelection.cursor(pos)),
    );
  }
  return EditorSelection.single(
    selection.anchor,
    selection.head ?? selection.anchor,
  );
}

interface ViewOptions {
  selection?: SelectionInput;
  extensions?: Extension[];
}

function buildView(doc: string, options: ViewOptions = {}): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = createEditorState(doc, {
    extensions: [
      // The real editor enables multiple selections; keymap commands map
      // every range, so the harness does too.
      EditorState.allowMultipleSelections.of(true),
      keymap.of([...listEditingKeymap]),
      ...(options.extensions ?? []),
    ],
  });
  const withSelection =
    options.selection === undefined
      ? state
      : state.update({ selection: toSelection(options.selection) }).state;
  ensureCompleteParse(withSelection);
  const view = new EditorView({ state: withSelection, parent });
  activeView = view;
  return view;
}

/** Cursor index just after the first `needle` (plus `offset`). */
function after(doc: string, needle: string, offset = 0): number {
  const index = doc.indexOf(needle);
  if (index < 0) throw new Error(`missing ${JSON.stringify(needle)} in doc`);
  return index + needle.length + offset;
}

function captureUserEvents(): {
  extension: Extension;
  events: (string | undefined)[];
} {
  const events: (string | undefined)[] = [];
  const extension = EditorView.updateListener.of((update) => {
    for (const tr of update.transactions) {
      events.push(tr.annotation(Transaction.userEvent));
    }
  });
  return { extension, events };
}

describe("listContinueEnter", () => {
  it.each([
    ["- item", "- "],
    ["* item", "* "],
    ["+ item", "+ "],
  ])("continues the bullet in %j", (doc, marker) => {
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(`${doc}\n${marker}`);
    expect(view.state.selection.main.head).toBe(doc.length + 1 + marker.length);
  });

  it.each([
    ["1. item", "2. "],
    ["9) item", "10) "],
    ["12. item", "13. "],
  ])("continues ordered item %j with %j", (doc, marker) => {
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(`${doc}\n${marker}`);
  });

  it.each(TASK_CHARS)(
    "continues a bullet task with status %j as unchecked",
    (char) => {
      const doc = `- [${char}] item`;
      const view = buildView(doc, { selection: doc.length });
      expect(listContinueEnter(view)).toBe(true);
      expect(view.state.doc.toString()).toBe(`${doc}\n- [ ] `);
    },
  );

  it.each([
    ["1. [x] item", "2. [ ] "],
    ["2) [/] item", "3) [ ] "],
  ])("continues ordered task %j with %j", (doc, marker) => {
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(`${doc}\n${marker}`);
  });

  it("continues a quoted list item", () => {
    const doc = "> - item";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> - item\n> - ");
  });

  it("continues a nested item with its indentation", () => {
    const doc = "  - item";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("  - item\n  - ");
  });

  it("clears an empty top-level item", () => {
    const view = buildView("- ", { selection: 2 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(view.state.selection.main.head).toBe(0);
  });

  it("clears trailing whitespace on an empty item", () => {
    // NBSP counts as empty content but not as marker whitespace, so the
    // cursor sits before the end of the line.
    const view = buildView("- \u00a0", { selection: 2 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("clears trailing whitespace on an empty quote", () => {
    const view = buildView("> \u00a0", { selection: 2 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("clears an empty quoted item back to the quote prefix", () => {
    const view = buildView("> - ", { selection: 4 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> ");
    expect(view.state.selection.main.head).toBe(2);
  });

  it("outdents an empty nested item, keeping the marker", () => {
    const doc = "- a\n    - ";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- a\n  - ");
    expect(view.state.selection.main.head).toBe(8);
  });

  it("outdents a whole indent unit", () => {
    const doc = "- a\n    - ";
    const view = buildView(doc, {
      selection: doc.length,
      extensions: [indentUnit.of("    ")],
    });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- a\n- ");
  });

  it("outdents a tab indent", () => {
    const doc = "- a\n\t- ";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- a\n- ");
  });

  it("outdents an empty quoted nested item", () => {
    const view = buildView(">   - ", { selection: 6 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> - ");
  });

  it("exits an empty quote line", () => {
    const view = buildView("> ", { selection: 2 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("outdents one level of a nested empty quote", () => {
    const view = buildView("> > ", { selection: 4 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> ");
    expect(view.state.selection.main.head).toBe(2);
  });

  it("continues a non-empty blockquote", () => {
    const doc = "> text";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> text\n> ");
  });

  it("continues a nested blockquote with its whole prefix", () => {
    const doc = "> > text";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> > text\n> > ");
  });

  it("suppresses a duplicate marker already after the cursor", () => {
    const doc = "- - nested";
    const view = buildView(doc, { selection: 2 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- \n- nested");
  });

  it("suppresses a duplicate ordered marker", () => {
    const doc = "1. a 2. b";
    const view = buildView(doc, { selection: 5 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("1. a \n2. b");
  });

  it("strips a duplicated quote prefix from the remainder", () => {
    const doc = "> - a > - b";
    const view = buildView(doc, { selection: 6 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> - a \n> - b");
  });

  it("declines before the item text", () => {
    const view = buildView("- item", { selection: 1 });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("- item");
  });

  it("declines a non-empty selection", () => {
    const view = buildView("- item", { selection: { anchor: 0, head: 5 } });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("- item");
  });

  it("declines plain text and thematic breaks", () => {
    for (const doc of ["plain text", "---"]) {
      const view = buildView(doc, { selection: doc.length });
      expect(listContinueEnter(view)).toBe(false);
      expect(view.state.doc.toString()).toBe(doc);
    }
  });

  it("declines inside a fenced code block", () => {
    const doc = "```\n- item\n```";
    const view = buildView(doc, { selection: after(doc, "- item") });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("declines inside a table", () => {
    const doc = "| a | b |\n| --- | --- |\n| - item | x |";
    const view = buildView(doc, { selection: after(doc, "- item") });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("declines inside an indented code block", () => {
    const doc = "text\n\n    - item";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("guards each cursor, not only the main one", () => {
    const doc = "```\n- code\n```\n\n- item";
    const codePos = after(doc, "- code");
    const listPos = doc.length;
    // Main range is the list cursor, so the code guard has to fire on a
    // secondary range: the code cursor still gets a plain newline.
    const view = buildView(doc, {
      selection: EditorSelection.create(
        [EditorSelection.cursor(codePos), EditorSelection.cursor(listPos)],
        1,
      ),
    });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(
      "```\n- code\n\n```\n\n- item\n- ",
    );
  });

  it("inserts a plain newline on a non-list cursor beside a list cursor", () => {
    const doc = "- one\nplain";
    const view = buildView(doc, {
      selection: [after(doc, "- one"), doc.length],
    });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- one\n- \nplain\n");
  });

  it("declines when every cursor is on plain text", () => {
    const view = buildView("one\ntwo", { selection: [3, 7] });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("one\ntwo");
  });

  it("continues a quoted task as an unchecked quoted task", () => {
    const doc = "> - [x] item";
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(`${doc}\n> - [ ] `);
  });

  it.each(["- ", "1. ", "- [ ] "])("clears the empty item %j", (doc) => {
    const view = buildView(doc, { selection: doc.length });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
  });

  it("continues several cursors on separate lines", () => {
    const doc = "- one\n- two";
    const view = buildView(doc, {
      selection: [after(doc, "- one"), doc.length],
    });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- one\n- \n- two\n- ");
  });

  it("splits the item when the cursor sits inside the text", () => {
    const view = buildView("- item", { selection: 3 });
    expect(listContinueEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- i\n- tem");
  });

  it("tags the change as input.type", () => {
    const capture = captureUserEvents();
    const view = buildView("- item", {
      selection: 6,
      extensions: [capture.extension],
    });
    listContinueEnter(view);
    expect(capture.events).toEqual(["input.type"]);
  });

  it("declines in a read-only editor", () => {
    const view = buildView("- item", {
      selection: 6,
      extensions: [EditorState.readOnly.of(true)],
    });
    expect(listContinueEnter(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("- item");
  });
});

describe("listShiftEnter", () => {
  it("aligns a bullet continuation to the item text", () => {
    const doc = "- item";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- item\n  ");
    expect(view.state.selection.main.head).toBe(doc.length + 3);
  });

  it("aligns a task continuation past the checkbox", () => {
    const doc = "- [ ] item";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- [ ] item\n      ");
  });

  it("aligns an ordered continuation", () => {
    const doc = "12. item";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("12. item\n    ");
  });

  it("keeps the quote prefix and aligns after the marker", () => {
    const doc = "> - [x] item";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> - [x] item\n>       ");
  });

  it("continues a quote-only line", () => {
    const doc = "> text";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> text\n> ");
  });

  it("expands a tab in the marker at the content column", () => {
    const doc = "-\titem";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("-\titem\n    ");
  });

  it("keeps a tab-indented prefix and aligns after it", () => {
    const doc = "- a\n\t- item";
    const view = buildView(doc, { selection: doc.length });
    expect(listShiftEnter(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("- a\n\t- item\n\t  ");
  });

  it("declines before the item text", () => {
    const view = buildView("- item", { selection: 1 });
    expect(listShiftEnter(view)).toBe(false);
  });

  it("declines plain text", () => {
    const view = buildView("plain", { selection: 5 });
    expect(listShiftEnter(view)).toBe(false);
  });

  it("declines inside fenced code", () => {
    const doc = "```\n- item\n```";
    const view = buildView(doc, { selection: after(doc, "- item") });
    expect(listShiftEnter(view)).toBe(false);
  });

  it("declines a non-empty selection", () => {
    const view = buildView("- item", { selection: { anchor: 0, head: 5 } });
    expect(listShiftEnter(view)).toBe(false);
  });

  it("tags the change as input.type", () => {
    const capture = captureUserEvents();
    const view = buildView("- item", {
      selection: 6,
      extensions: [capture.extension],
    });
    listShiftEnter(view);
    expect(capture.events).toEqual(["input.type"]);
  });
});

describe("listSmartBackspace", () => {
  it.each(TASK_CHARS)("removes a bullet task marker with status %j", (char) => {
    const doc = `- [${char}] item`;
    const view = buildView(doc, { selection: after(doc, `- [${char}] `) });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("item");
    expect(view.state.selection.main.head).toBe(0);
  });

  it.each([
    ["- item", "- "],
    ["1. item", "1. "],
    ["12) item", "12) "],
    ["1) [x] item", "1) [x] "],
  ])("removes the marker from %j", (doc, marker) => {
    const view = buildView(doc, { selection: marker.length });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("item");
  });

  it("removes a marker inside a quote, keeping the quote", () => {
    const doc = "> - item";
    const view = buildView(doc, { selection: 4 });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> item");
    expect(view.state.selection.main.head).toBe(2);
  });

  it("removes a quoted task marker in one step", () => {
    const doc = "> - [ ] item";
    const view = buildView(doc, { selection: 8 });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("> item");
  });

  it("removes a marker after indentation, keeping the indent", () => {
    const doc = "  - item";
    const view = buildView(doc, { selection: 4 });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("  item");
  });

  it("declines away from the item text start", () => {
    const view = buildView("- item", { selection: 4 });
    expect(listSmartBackspace(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("- item");
  });

  it("declines a non-empty selection", () => {
    const view = buildView("- item", { selection: { anchor: 0, head: 2 } });
    expect(listSmartBackspace(view)).toBe(false);
  });

  it("declines inside fenced code", () => {
    const doc = "```\n- item\n```";
    const view = buildView(doc, { selection: after(doc, "- ", 2) });
    expect(listSmartBackspace(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("removes markers at several cursors", () => {
    const doc = "- one\n- two";
    const view = buildView(doc, {
      selection: [2, 8],
    });
    expect(listSmartBackspace(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("one\ntwo");
  });

  it("tags the change as delete.backward", () => {
    const capture = captureUserEvents();
    const view = buildView("- item", {
      selection: 2,
      extensions: [capture.extension],
    });
    listSmartBackspace(view);
    expect(capture.events).toEqual(["delete.backward"]);
  });
});

describe("listSmartHome", () => {
  it("toggles from the text to the content start and back to column zero", () => {
    const doc = "- item";
    const view = buildView(doc, { selection: doc.length });
    expect(listSmartHome(view)).toBe(true);
    expect(view.state.selection.main.head).toBe(2);
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(0);
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(2);
  });

  it("jumps past a task checkbox", () => {
    const doc = "- [ ] item";
    const view = buildView(doc, { selection: doc.length });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(6);
  });

  it("jumps to the quote content start", () => {
    const doc = "> text";
    const view = buildView(doc, { selection: doc.length });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(2);
  });

  it("moves out of the marker to column zero", () => {
    const view = buildView("- item", { selection: 1 });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(0);
  });

  it("moves out of a quote prefix to column zero", () => {
    const doc = "> text";
    const view = buildView(doc, { selection: 1 });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(0);
  });

  it("treats an indented line's content start as the target", () => {
    const doc = "  text";
    const view = buildView(doc, { selection: doc.length });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(2);
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(0);
  });

  it("keeps standard line-start behaviour inside fenced code", () => {
    const doc = "```\n- item\n```";
    const view = buildView(doc, { selection: after(doc, "- item") });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(doc.indexOf("- item"));
  });

  it("keeps standard line-start behaviour inside tables", () => {
    const doc = "| a | b |\n| --- | --- |\n| - item | x |";
    const view = buildView(doc, { selection: after(doc, "- item") });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(doc.indexOf("| - item"));
  });

  it("keeps standard line-start behaviour inside indented code blocks", () => {
    const doc = "text\n\n    1. a";
    const view = buildView(doc, { selection: doc.length });
    listSmartHome(view);
    // The code text is not an ordered marker: Smart Home leaves it alone and
    // stays at the line start like a plain line.
    expect(view.state.selection.main.head).toBe(doc.indexOf("    1. a"));
  });

  it("handles plain text like the default Home", () => {
    const view = buildView("hello", { selection: 5 });
    listSmartHome(view);
    expect(view.state.selection.main.head).toBe(0);
  });

  it("maps every range", () => {
    const doc = "- one\n- two";
    const view = buildView(doc, {
      selection: [after(doc, "- one"), doc.length],
    });
    listSmartHome(view);
    expect(view.state.selection.ranges.map((range) => range.head)).toEqual([
      2, 8,
    ]);
  });

  it("runs from the Home key", () => {
    const view = buildView("- item", { selection: 6 });
    expect(dispatchKeyEvent(view, "Home")).toBe(true);
    expect(view.state.selection.main.head).toBe(2);
  });
});

describe("listSmartHomeSelect", () => {
  it("extends the selection to the content start, keeping the anchor", () => {
    const doc = "- item";
    const view = buildView(doc, { selection: doc.length });
    expect(listSmartHomeSelect(view)).toBe(true);
    const range = view.state.selection.main;
    expect(range.anchor).toBe(doc.length);
    expect(range.head).toBe(2);
  });

  it("extends again to column zero", () => {
    const doc = "- item";
    const view = buildView(doc, { selection: doc.length });
    listSmartHomeSelect(view);
    listSmartHomeSelect(view);
    const range = view.state.selection.main;
    expect(range.anchor).toBe(doc.length);
    expect(range.head).toBe(0);
  });

  it("runs from Shift+Home", () => {
    const view = buildView("- item", { selection: 6 });
    expect(dispatchKeyEvent(view, "Home", { shift: true })).toBe(true);
    const range = view.state.selection.main;
    expect(range.anchor).toBe(6);
    expect(range.head).toBe(2);
  });
});

describe("listEditingKeymap", () => {
  it("binds Enter, Backspace and Home", () => {
    const keys = listEditingKeymap.map((binding) => binding.key ?? binding.mac);
    expect(keys).toEqual(["Enter", "Backspace", "Home", "Cmd-ArrowLeft"]);
  });

  it("binds Cmd-ArrowLeft on mac to the Smart Home commands", () => {
    const binding = listEditingKeymap.find(
      (candidate) => candidate.mac === "Cmd-ArrowLeft",
    );
    expect(binding?.run).toBe(listSmartHome);
    expect(binding?.shift).toBe(listSmartHomeSelect);
  });

  it("continues a list from the Enter key", () => {
    const view = buildView("- item", { selection: 6 });
    expect(dispatchKeyEvent(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe("- item\n- ");
  });

  it("runs Shift+Enter for an aligned continuation", () => {
    const view = buildView("- item", { selection: 6 });
    expect(dispatchKeyEvent(view, "Enter", { shift: true })).toBe(true);
    expect(view.state.doc.toString()).toBe("- item\n  ");
  });

  it("removes a marker from the Backspace key", () => {
    const view = buildView("- item", { selection: 2 });
    expect(dispatchKeyEvent(view, "Backspace")).toBe(true);
    expect(view.state.doc.toString()).toBe("item");
  });
});
