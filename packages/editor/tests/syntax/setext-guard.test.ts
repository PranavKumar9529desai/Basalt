import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../_helpers";

function nodeNames(doc: string): string[] {
  const { tree } = parseMarkdown(doc, { pipes: false });
  const names: string[] = [];
  tree.iterate({
    enter(node) {
      names.push(node.name);
    },
  });
  return names;
}

describe("setext guard — a line of exactly == is never a heading underline", () => {
  it("keeps the paragraph a stranded == would have promoted", () => {
    const names = nodeNames("hello\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names).toContain("Paragraph");
  });

  it("keeps the highlight and the paragraph for a colorized highlight", () => {
    const names = nodeNames("==🟡new==\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names).toContain("Highlight");
  });

  it("keeps the paragraph when the closing pair is still on its own line", () => {
    const names = nodeNames("==🟡new\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names).toContain("Paragraph");
  });

  it("continues the paragraph past the == line", () => {
    const { tree } = parseMarkdown("para\n==\nstill text", { pipes: false });
    const paragraphs: Array<{ from: number; to: number }> = [];
    tree.iterate({
      enter(node) {
        if (node.name === "Paragraph") {
          paragraphs.push({ from: node.from, to: node.to });
        }
      },
    });
    expect(paragraphs).toEqual([{ from: 0, to: 18 }]);
  });

  it("allows trailing spaces after the pair", () => {
    expect(nodeNames("hello\n==  ")).not.toContain("SetextHeading1");
  });

  it("keeps real setext underlines", () => {
    expect(nodeNames("hello\n=")).toContain("SetextHeading1");
    expect(nodeNames("hello\n===")).toContain("SetextHeading1");
    expect(nodeNames("hello\n--")).toContain("SetextHeading2");
    // The built-in HR/setext precedence must survive the guard.
    expect(nodeNames("hello\n---")).toContain("SetextHeading2");
  });

  it("still separates paragraphs on a blank line", () => {
    const names = nodeNames("hello\n\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names.filter((name) => name === "Paragraph")).toHaveLength(2);
  });
});
