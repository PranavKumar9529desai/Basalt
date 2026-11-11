/**
 * Tier 2/3 — preview tests for `src/preview/frontmatter.ts`
 * (`handleFrontmatterFallback`).
 *
 * Behavior contract (values pinned from real trees):
 *  - `handleFrontmatterFallback` is a regex fallback used when no node exists:
 *    line 1 must be exactly `---`; it classes lines up to and including the
 *    closing `---`, with key marks on interior lines.
 */
import { describe, expect, it } from "vitest";
import { handleFrontmatterFallback } from "../../src/preview/frontmatter";
import { makeContext, makeCollector } from "../_helpers";

describe("handleFrontmatterFallback", () => {
  it("classes a --- delimited block and marks interior keys", () => {
    const { ctx } = makeContext("---\ntitle: x\n---\nbody");
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toContainEqual({
      pos: 0,
      className: "cm-live-frontmatter",
    });
    expect(c.lines).toContainEqual({
      pos: 0,
      className: "cm-live-frontmatter-fence",
    });
    expect(c.lines).toContainEqual({
      pos: 13,
      className: "cm-live-frontmatter",
    });
    expect(c.lines).toContainEqual({
      pos: 13,
      className: "cm-live-frontmatter-fence",
    });
    expect(c.marks).toContainEqual({
      from: 4,
      to: 9,
      className: "cm-live-frontmatter-key",
    });
  });

  it("adds nothing when the doc does not start with ---", () => {
    const { ctx } = makeContext("no frontmatter here");
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toHaveLength(0);
    expect(c.marks).toHaveLength(0);
  });
});
