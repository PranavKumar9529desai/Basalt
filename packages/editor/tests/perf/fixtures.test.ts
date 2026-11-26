import { describe, expect, it } from "vitest";

import {
  ALL_PROFILES,
  generateProfileDoc,
  keystrokesForSize,
} from "../../src/perf/fixtures";
import { parseMarkdown } from "../_helpers";

function lezerNodeCounts(doc: string): Map<string, number> {
  const { tree } = parseMarkdown(doc, { pipes: false });
  const counts = new Map<string, number>();
  tree.iterate({
    enter: (n) => {
      counts.set(n.name, (counts.get(n.name) ?? 0) + 1);
    },
  });
  return counts;
}

describe("generateProfileDoc", () => {
  describe("size targets", () => {
    for (const profile of ALL_PROFILES) {
      for (const size of [10 * 1024, 100 * 1024]) {
        it(`${profile} @ ${size / 1024}KB produces ≥ target bytes`, () => {
          const doc = generateProfileDoc(profile, size);
          expect(doc.length).toBeGreaterThanOrEqual(size);
          // Should not wildly overshoot (allow 50% slack for block granularity)
          expect(doc.length).toBeLessThan(size * 1.5);
        });
      }
    }
  });

  describe("determinism", () => {
    it("same (profile, size, seed) → same doc", () => {
      const a = generateProfileDoc("heavy-mixed", 10 * 1024, 42);
      const b = generateProfileDoc("heavy-mixed", 10 * 1024, 42);
      expect(a).toBe(b);
    });

    it("different seed → different doc", () => {
      const a = generateProfileDoc("heavy-mixed", 10 * 1024, 42);
      const b = generateProfileDoc("heavy-mixed", 10 * 1024, 99);
      expect(a).not.toBe(b);
    });
  });

  describe("content markers", () => {
    it("heavy-mixed contains math, images, tables, callouts, wikilinks", () => {
      const doc = generateProfileDoc("heavy-mixed", 50 * 1024);
      expect(doc).toContain("$\\nabla");
      expect(doc).toContain("$$");
      expect(doc).toContain("data:image/svg+xml");
      expect(doc).toContain("![[");
      expect(doc).toContain("| ---");
      expect(doc).toContain("> [!");
      expect(doc).toContain("```mermaid");
      expect(doc).toContain("```dql");
      expect(doc).toContain("[[linked-note-");
      expect(doc).toContain("#tag");
    });

    it("math-physics-storm is dominated by math", () => {
      const doc = generateProfileDoc("math-physics-storm", 50 * 1024);
      const mathCount =
        (doc.match(/\$[^$]/g)?.length ?? 0) +
        (doc.match(/\$\$/g)?.length ?? 0);
      // Should have substantial math content
      expect(mathCount).toBeGreaterThan(20);
    });

    it("asset-media-heavy has dense images and embeds", () => {
      const doc = generateProfileDoc("asset-media-heavy", 50 * 1024);
      const imgCount = (doc.match(/!\[/g)?.length ?? 0);
      const embedCount = (doc.match(/!\[\[/g)?.length ?? 0);
      expect(imgCount + embedCount).toBeGreaterThan(10);
    });

    it("table-callout-dense has large tables and callouts", () => {
      const doc = generateProfileDoc("table-callout-dense", 50 * 1024);
      const tableHeaders = (doc.match(/\| ---/g)?.length ?? 0);
      const callouts = (doc.match(/> \[!/g)?.length ?? 0);
      expect(tableHeaders).toBeGreaterThan(2);
      expect(callouts).toBeGreaterThan(2);
    });
  });

  describe("block separation", () => {
    it("all profiles use \\n\\n block separators", () => {
      for (const profile of ALL_PROFILES) {
        const doc = generateProfileDoc(profile, 10 * 1024);
        // Should not have single-newline joins that merge blocks
        const blocks = doc.split("\n\n");
        expect(blocks.length).toBeGreaterThan(5);
      }
    });
  });

  describe("frontmatter", () => {
    it("every profile starts with YAML frontmatter", () => {
      for (const profile of ALL_PROFILES) {
        const doc = generateProfileDoc(profile, 10 * 1024);
        expect(doc.startsWith("---\n")).toBe(true);
        expect(doc).toContain("title: Benchmark Fixture");
      }
    });
  });

  describe("keystrokesForSize", () => {
    it("returns smaller counts for edge tiers", () => {
      const small = keystrokesForSize(100 * 1024);
      const edge = keystrokesForSize(1024 * 1024);
      expect(small.keystrokes).toBeGreaterThan(edge.keystrokes);
      expect(small.warmup).toBeGreaterThan(edge.warmup);
    });
  });

  describe("edge size tiers", () => {
    it("generates 1MB doc without error", () => {
      const doc = generateProfileDoc("heavy-mixed", 1024 * 1024);
      expect(doc.length).toBeGreaterThanOrEqual(1024 * 1024);
    });

    it("generates 2MB doc without error", () => {
      const doc = generateProfileDoc("heavy-mixed", 2 * 1024 * 1024);
      expect(doc.length).toBeGreaterThanOrEqual(2 * 1024 * 1024);
    });
  });

  describe("Lezer syntax parsing", () => {
    it("heavy-mixed parses into InlineMath, BlockMath, Table, WikiLink, Image, FencedCode", () => {
      const counts = lezerNodeCounts(
        generateProfileDoc("heavy-mixed", 50 * 1024),
      );
      for (const name of [
        "InlineMath",
        "BlockMath",
        "Table",
        "WikiLink",
        "Image",
        "FencedCode",
      ]) {
        expect(counts.get(name) ?? 0, `expected ${name}`).toBeGreaterThan(0);
      }
    });

    it("math-physics-storm parses dense InlineMath and BlockMath", () => {
      const counts = lezerNodeCounts(
        generateProfileDoc("math-physics-storm", 30 * 1024),
      );
      expect(counts.get("InlineMath") ?? 0).toBeGreaterThan(10);
      expect(counts.get("BlockMath") ?? 0).toBeGreaterThan(5);
    });

    it("asset-media-heavy parses Image and EmbedMark", () => {
      const counts = lezerNodeCounts(
        generateProfileDoc("asset-media-heavy", 30 * 1024),
      );
      expect(counts.get("Image") ?? 0).toBeGreaterThan(5);
      expect(counts.get("EmbedMark") ?? 0).toBeGreaterThan(5);
    });

    it("table-callout-dense parses Table, Blockquote, and FencedCode", () => {
      const counts = lezerNodeCounts(
        generateProfileDoc("table-callout-dense", 30 * 1024),
      );
      expect(counts.get("Table") ?? 0).toBeGreaterThan(2);
      expect(counts.get("Blockquote") ?? 0).toBeGreaterThan(2);
      expect(counts.get("FencedCode") ?? 0).toBeGreaterThan(2);
    });
  });
});
