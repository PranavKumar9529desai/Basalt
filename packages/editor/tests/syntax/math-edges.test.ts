import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../_helpers/parse-markdown";
import {
  parseMarkdownTable,
  parseTableSource,
  serializeTableSource,
} from "../../src/tables/model";

/**
 * Math delimiter edge cases, pinned as grammar behaviour.
 *
 * The rules exist so a table cell, callout body, and document body all agree;
 * when Obsidian parity requires a change, this file is the contract to edit.
 */

function names(doc: string): string[] {
  const out: string[] = [];
  parseMarkdown(doc).tree.iterate({
    enter(node) {
      out.push(node.name);
    },
  });
  return out;
}

describe("math delimiters", () => {
  it("never opens on currency, escaped dollars, or code spans", () => {
    expect(names("$100 and more")).not.toContain("InlineMath");
    expect(names("price \\$5 and \\$x\\$")).not.toContain("InlineMath");
    expect(names("text `$x$` end")).not.toContain("InlineMath");
    expect(names("[l](https://e.com/$x$)")).not.toContain("InlineMath");
  });

  it("keeps unbalanced dollars literal", () => {
    expect(names("unbalanced $x here")).not.toContain("InlineMath");
    expect(names("$$unbalanced")).not.toContain("BlockMath");
  });

  it("parses display math mid-sentence as a block node", () => {
    // Obsidian breaks the line here too; the widget renders as a block.
    expect(names("before $$x$$ after")).toContain("BlockMath");
  });

  it("documents multi-line inline math as unsupported", () => {
    // `addDelimiter` pairs within one line; a `$…$` split across lines stays
    // literal. Pin it so a future grammar change is a deliberate decision.
    expect(names("$a\n+ b$")).not.toContain("InlineMath");
  });
});

describe("math inside GFM table cells", () => {
  it("keeps an escaped pipe inside a math cell as one column", () => {
    const parsed = parseMarkdownTable("| $a \\vert b$ | x |\n|---|---|\n| 1 | 2 |");
    expect(parsed.headers).toEqual(["$a \\vert b$", "x"]);
  });

  it("preserves LaTeX backslashes in a cell", () => {
    const parsed = parseMarkdownTable("| $\\frac{1}{2}$ | x |\n|---|---|");
    expect(parsed.headers[0]).toBe("$\\frac{1}{2}$");
  });

  it("treats an escaped backslash before a pipe as a delimiter", () => {
    // `\\|`: the backslash is escaped, so the pipe still splits columns.
    const parsed = parseMarkdownTable("| a \\\\| b |\n|---|---|");
    expect(parsed.headers).toEqual(["a \\", "b"]);
  });

  it("round-trips an escaped pipe without splitting on serialize", () => {
    const source = parseTableSource("| a \\| b | x |\n|---|---|\n| 1 | 2 |");
    expect(source).not.toBeNull();
    const text = serializeTableSource(source!);
    expect(text).toContain("a \\| b");
    expect(parseTableSource(text)!.rows[0]).toEqual(["a | b", "x"]);
  });

  it("splits a bare pipe inside math, matching GFM (use \\vert)", () => {
    // A literal `|` is a column separator in GFM, even inside `$…$`.
    const parsed = parseMarkdownTable("| $|x|$ | y |\n|---|---|\n| 1 | 2 |");
    expect(parsed.headers).toEqual(["$", "x", "$", "y"]);
  });
});
