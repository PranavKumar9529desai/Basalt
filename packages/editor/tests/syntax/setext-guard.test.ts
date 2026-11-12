import { describe, expect, it } from "vitest";
import { collectNodeNames, parseMarkdown } from "../_helpers";

function namesOf(doc: string): string[] {
  return collectNodeNames(parseMarkdown(doc, { pipes: false }).tree);
}

describe("setext guard — a line of exactly == is never a heading underline", () => {
  it("keeps the paragraph a stranded == would have promoted", () => {
    const names = namesOf("hello\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names).toContain("Paragraph");
  });

  it("keeps the highlight and the paragraph for a colorized highlight", () => {
    const names = namesOf("==🟡new==\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names).toContain("Highlight");
  });

  it("keeps the paragraph when the closing pair is still on its own line", () => {
    const names = namesOf("==🟡new\n==");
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
    expect(namesOf("hello\n==  ")).not.toContain("SetextHeading1");
  });

  it("keeps real setext underlines", () => {
    expect(namesOf("hello\n=")).toContain("SetextHeading1");
    expect(namesOf("hello\n===")).toContain("SetextHeading1");
    expect(namesOf("hello\n--")).toContain("SetextHeading2");
    // The built-in HR/setext precedence must survive the guard.
    expect(namesOf("hello\n---")).toContain("SetextHeading2");
  });

  it("keeps a later === underline in the same paragraph", () => {
    const names = namesOf("para\n==\nmore\n===");
    expect(names).toContain("SetextHeading1");
  });

  it("still separates paragraphs on a blank line", () => {
    const names = namesOf("hello\n\n==");
    expect(names).not.toContain("SetextHeading1");
    expect(names.filter((name) => name === "Paragraph")).toHaveLength(2);
  });
});
