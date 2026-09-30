/**
 * The typing benchmark's synthetic doc must actually contain the constructs
 * this package dispatches work for. A fixture of prose, headings and `rust`
 * fences parses fine and measures fine, but never reaches the table /
 * task-query / mermaid / HTML / math widget dispatch — so every per-keystroke
 * number taken from it silently prices the wrong thing. This is the gate that
 * stops that regressing.
 */
import { describe, expect, it } from "vitest";
import { generateMarkdownDoc } from "../../src/perf/benchmark";
import { parseMarkdown } from "../_helpers";

/** `pipes: false` — `|` is literal table text here, not a cursor marker. */
function nodeCounts(doc: string): Map<string, number> {
  const { tree } = parseMarkdown(doc, { pipes: false });
  const counts = new Map<string, number>();
  tree.iterate({
    enter: (n) => {
      counts.set(n.name, (counts.get(n.name) ?? 0) + 1);
    },
  });
  return counts;
}

describe("generateMarkdownDoc — benchmark fixture shape", () => {
  const counts = nodeCounts(generateMarkdownDoc(20 * 1024));

  it.each(["Table", "TasksQuery", "Mermaid", "HTMLBlock", "InlineMath"])(
    "emits %s nodes so the benchmark prices block widgets",
    (name) => {
      expect(counts.get(name) ?? 0).toBeGreaterThan(0);
    },
  );

  it("separates blocks, so no block swallows the next", () => {
    const doc = generateMarkdownDoc(20 * 1024);
    const { tree } = parseMarkdown(doc, { pipes: false });
    // A GFM table cannot interrupt a paragraph, and a CommonMark HTML block
    // runs to the next blank line. Without blank-line separation the tables
    // vanish and each <div> eats everything after it.
    const tables: string[] = [];
    const html: string[] = [];
    tree.iterate({
      enter: (n) => {
        if (n.name === "Table") tables.push(doc.slice(n.from, n.to));
        if (n.name === "HTMLBlock") html.push(doc.slice(n.from, n.to));
      },
    });
    for (const t of tables) expect(t.split("\n").length).toBeLessThanOrEqual(4);
    for (const h of html) expect(h).not.toContain("```");
  });
});
