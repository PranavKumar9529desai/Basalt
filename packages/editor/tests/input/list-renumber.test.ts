import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { listRenumberExtension } from "../../src/input/list-renumber";
import { basaltMarkdownExtensions } from "../_helpers/parse-markdown";

function createState(doc: string, tabSize = 4): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      markdown({
        base: markdownLanguage,
        extensions: basaltMarkdownExtensions,
      }),
      EditorState.tabSize.of(tabSize),
      listRenumberExtension,
    ],
  });
}

function apply(doc: string, spec: TransactionSpec, tabSize = 4): string {
  return createState(doc, tabSize).update(spec).state.doc.toString();
}

function type(
  doc: string,
  changes: TransactionSpec["changes"],
  tabSize = 4,
): string {
  return apply(doc, { changes, userEvent: "input.type" }, tabSize);
}

/** Offset of `needle` (plus `offset`) in `doc`; keeps specs readable. */
function pos(doc: string, needle: string, offset = 0): number {
  const index = doc.indexOf(needle);
  if (index < 0) throw new Error(`missing ${JSON.stringify(needle)} in ${doc}`);
  return index + offset;
}

describe("ordered-list renumbering on insert", () => {
  it("renumbers the run after an item is inserted in the middle", () => {
    const doc = "1. a\n2. b\n3. c";
    expect(type(doc, { from: pos(doc, "\n"), insert: "\n2. x" })).toBe(
      "1. a\n2. x\n3. b\n4. c",
    );
  });

  it("renumbers the run after an item is inserted at the start", () => {
    expect(type("1. a\n2. b", { from: 0, insert: "1. x\n" })).toBe(
      "1. x\n2. a\n3. b",
    );
  });

  it("does not renumber an unrelated run across a paragraph", () => {
    const doc = "1. a\n2. b\n\nparagraph\n\n1. x\n3. y";
    expect(
      type(doc, {
        from: pos(doc, "paragraph") + "paragraph".length,
        insert: "!",
      }),
    ).toBe("1. a\n2. b\n\nparagraph!\n\n1. x\n3. y");
  });

  it("renumbers every run touched by a multi-range transaction", () => {
    const doc = "1. a\n3. b\n\nparagraph\n\n1. x\n3. y";
    expect(
      type(doc, [
        { from: pos(doc, "a") + 1, insert: "1" },
        { from: pos(doc, "x") + 1, insert: "2" },
      ]),
    ).toBe("1. a1\n2. b\n\nparagraph\n\n1. x2\n2. y");
  });
});

describe("ordered-list renumbering on delete", () => {
  it("closes the gap left by a deleted middle item", () => {
    const doc = "1. a\n2. b\n3. c";
    const from = pos(doc, "2. b");
    expect(
      apply(doc, {
        changes: { from, to: from + "2. b\n".length },
        userEvent: "delete",
      }),
    ).toBe("1. a\n2. c");
  });

  it("keeps a custom start when the first item is deleted", () => {
    const doc = "5. a\n6. b\n7. c";
    const to = "5. a\n".length;
    expect(apply(doc, { changes: { from: 0, to }, userEvent: "delete" })).toBe(
      "5. b\n6. c",
    );
  });

  it("leaves a consistent run alone when the last item is deleted", () => {
    const doc = "1. a\n2. b\n3. c";
    const from = pos(doc, "3. c") - 1;
    expect(
      apply(doc, {
        changes: { from, to: from + "\n3. c".length },
        userEvent: "delete",
      }),
    ).toBe("1. a\n2. b");
  });
});

describe("ordered-list renumbering on indent changes", () => {
  it("renumbers outer siblings after an item is outdented", () => {
    const doc = "1. a\n  2. b\n2. c";
    expect(
      apply(doc, {
        changes: { from: pos(doc, "2. b") - 2, to: pos(doc, "2. b") },
        userEvent: "delete.dedent",
      }),
    ).toBe("1. a\n2. b\n3. c");
  });

  it("renumbers outer siblings after an item is indented", () => {
    const doc = "1. a\n2. b\n3. c";
    expect(
      apply(doc, {
        changes: { from: pos(doc, "2. b"), insert: "  " },
        userEvent: "input.indent",
      }),
    ).toBe("1. a\n  2. b\n2. c");
  });
});

describe("ordered-list renumbering on move", () => {
  it("renumbers both items after a reorder", () => {
    const doc = "1. a\n2. b\n3. c";
    expect(
      apply(doc, {
        changes: {
          from: pos(doc, "2. b"),
          to: doc.length,
          insert: "3. c\n2. b",
        },
        userEvent: "move.line",
      }),
    ).toBe("1. a\n2. c\n3. b");
  });

  it("renumbers from the run start after the first item moves down", () => {
    const doc = "1. a\n2. b";
    expect(
      apply(doc, {
        changes: { from: 0, to: doc.length, insert: "2. b\n1. a" },
        userEvent: "move.line",
      }),
    ).toBe("1. b\n2. a");
  });
});

describe("custom starts, delimiters and tasks", () => {
  it("keeps an authored start number and continues from it", () => {
    expect(type("1. a\n3. b\n4. c", { from: 0, to: 1, insert: "5" })).toBe(
      "5. a\n6. b\n7. c",
    );
  });

  it("keeps the existing start number when item content is edited", () => {
    expect(
      type("5. a\n6. b", { from: pos("5. a\n6. b", "a") + 1, insert: "x" }),
    ).toBe("5. ax\n6. b");
  });

  it("normalizes a hand-typed number in the middle of a run", () => {
    expect(
      type("1. a\n2. b", {
        from: pos("1. a\n2. b", "2"),
        to: pos("1. a\n2. b", "2") + 1,
        insert: "5",
      }),
    ).toBe("1. a\n2. b");
  });

  it("keeps the `)` delimiter while renumbering", () => {
    const doc = "1) a\n2) b\n3) c";
    const from = pos(doc, "2) b");
    expect(
      apply(doc, {
        changes: { from, to: from + "2) b\n".length },
        userEvent: "delete",
      }),
    ).toBe("1) a\n2) c");
  });

  it("keeps a mixed delimiter on the renumbered line", () => {
    expect(
      type("1. a\n7) b", { from: pos("1. a\n7) b", "a") + 1, insert: "x" }),
    ).toBe("1. ax\n2) b");
  });

  it("keeps task checkboxes while renumbering", () => {
    const doc = "1. [x] a\n2. [/] b\n3. [ ] c";
    const from = pos(doc, "2. [/] b");
    expect(
      apply(doc, {
        changes: { from, to: from + "2. [/] b\n".length },
        userEvent: "delete",
      }),
    ).toBe("1. [x] a\n2. [ ] c");
  });

  it("keeps checkboxes of a newly inserted task", () => {
    const doc = "1. [x] a\n2. [/] b";
    expect(
      type(doc, {
        from: pos(doc, "1. [x] a") + "1. [x] a".length,
        insert: "\n2. [ ] x",
      }),
    ).toBe("1. [x] a\n2. [ ] x\n3. [/] b");
  });
});

describe("nested sublists renumber independently", () => {
  it.each([
    ["2-space", "  "],
    ["4-space", "    "],
  ])(
    "keeps the %s nested run separate from the outer run",
    (_label, indent) => {
      const doc = `1. a\n${indent}1. x\n${indent}3. y\n2. b`;
      const edited = `${indent}3. y`;
      expect(
        type(doc, { from: pos(doc, edited) + edited.length, insert: "z" }),
      ).toBe(`1. a\n${indent}1. x\n${indent}2. yz\n2. b`);
    },
  );

  it("keeps a tab-indented nested run separate from the outer run", () => {
    const doc = "1. a\n\t1. x\n\t3. y\n2. b";
    expect(
      type(doc, { from: pos(doc, "\t3. y") + "\t3. y".length, insert: "z" }, 4),
    ).toBe("1. a\n\t1. x\n\t2. yz\n2. b");
  });

  it("skips over a deeper sublist while scanning the parent run", () => {
    const doc = "1. a\n  1. x\n    1. deep\n  3. y";
    expect(
      type(doc, { from: pos(doc, "  3. y") + "  3. y".length, insert: "z" }),
    ).toBe("1. a\n  1. x\n    1. deep\n  2. yz");
  });
});

describe("blockquote runs", () => {
  it("renumbers inside the quote depth", () => {
    const doc = "> 1. a\n> 3. b";
    expect(
      type(doc, { from: pos(doc, "> 3. b") + "> 3. b".length, insert: "x" }),
    ).toBe("> 1. a\n> 2. bx");
  });

  it("does not bleed across quote depths", () => {
    const doc = "> 1. a\n> 3. b\n1. c";
    expect(
      type(doc, { from: pos(doc, "1. c") + "1. c".length, insert: "x" }),
    ).toBe("> 1. a\n> 3. b\n1. cx");
  });
});

describe("syntax-tree exclusions", () => {
  it("never renumbers ordered-looking lines inside a fenced code block", () => {
    const doc = "```\n1. a\n3. b\n```\n";
    const from = pos(doc, "3. b");
    expect(type(doc, { from, to: from + 1, insert: "9" })).toBe(
      "```\n1. a\n9. b\n```\n",
    );
  });

  it("never renumbers ordered-looking lines inside an indented code block", () => {
    const doc = "text\n\n    1. a\n    3. b\n";
    const from = pos(doc, "3. b");
    expect(type(doc, { from, to: from + 1, insert: "9" })).toBe(
      "text\n\n    1. a\n    9. b\n",
    );
  });

  it("never renumbers ordered-looking table rows", () => {
    const doc = "1. a\n| h | h\n--- | ---\n3. c | d\n";
    const from = pos(doc, "3. c");
    expect(type(doc, { from, to: from + 1, insert: "9" })).toBe(
      "1. a\n| h | h\n--- | ---\n9. c | d\n",
    );
  });

  it("never renumbers ordered-looking frontmatter lines", () => {
    const doc = "---\n1. a\n3. b\n---\n1. c\n";
    const from = pos(doc, "3. b");
    expect(type(doc, { from, to: from + 1, insert: "9" })).toBe(
      "---\n1. a\n9. b\n---\n1. c\n",
    );
  });
});

describe("transaction guards", () => {
  const doc = "1. a\n9. b";

  it.each([
    "input.set",
    "input.renumber",
    "undo",
    "redo",
    "input.type.compose",
  ])("does not renumber on %s", (userEvent) => {
    expect(
      apply(doc, {
        changes: { from: pos(doc, "a") + 1, insert: "x" },
        userEvent,
      }),
    ).toBe("1. ax\n9. b");
  });

  it("does not renumber on a `set` annotation", () => {
    expect(
      apply(doc, {
        changes: { from: pos(doc, "a") + 1, insert: "x" },
        userEvent: "set",
      }),
    ).toBe("1. ax\n9. b");
  });

  it("does nothing for a selection-only transaction", () => {
    const state = createState(doc);
    const tr = state.update({ selection: { anchor: 0 } });
    expect(tr.docChanged).toBe(false);
    expect(tr.state.doc.toString()).toBe(doc);
  });
});

describe("dispatch", () => {
  it("tags the follow-up transaction as input.renumber", () => {
    const doc = "1. a\n3. b";
    const tr = createState(doc).update({
      changes: { from: pos(doc, "a") + 1, insert: "x" },
      userEvent: "input.type",
    });
    expect(tr.state.doc.toString()).toBe("1. ax\n2. b");
    const events = tr.annotations
      .filter((annotation) => annotation.type === Transaction.userEvent)
      .map((annotation) => annotation.value);
    expect(events).toContain("input.renumber");
  });

  it("does not re-enter on the renumber transaction", () => {
    const doc = "1. a\n3. b";
    const first = createState(doc).update({
      changes: { from: pos(doc, "a") + 1, insert: "x" },
      userEvent: "input.type",
    });
    expect(first.state.doc.toString()).toBe("1. ax\n2. b");
    const second = first.state.update({
      changes: {
        from: pos("1. ax\n2. b", "2"),
        to: pos("1. ax\n2. b", "2") + 1,
        insert: "9",
      },
      userEvent: "input.renumber",
    });
    expect(second.state.doc.toString()).toBe("1. ax\n9. b");
  });
});
