/**
 * Tier 2/3 — preview tests for `src/preview/frontmatter.ts`
 * (`handleFrontmatterFallback`).
 *
 * Behavior contract (values pinned from real trees):
 *  - `handleFrontmatterFallback` styles a strict-scanner frontmatter block when
 *    no node exists: BOM and `...` accepted, padded fences and four dashes
 *    rejected, closer-at-EOF yields no strict bounds. It paints at most 200
 *    lines as decoration, with key marks on interior lines.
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

  it("accepts a leading BOM", () => {
    const text = "\uFEFF---\ntitle: x\n---\nbody\n";
    const { ctx } = makeContext(text);
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toContainEqual({
      pos: 0,
      className: "cm-live-frontmatter-fence",
    });
    expect(c.lines).toContainEqual({
      pos: text.indexOf("\n---") + 1,
      className: "cm-live-frontmatter-fence",
    });
  });

  it("accepts `...` as the closer", () => {
    const text = "---\nkey: v\n...\nbody\n";
    const { ctx } = makeContext(text);
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toContainEqual({
      pos: text.indexOf("\n...") + 1,
      className: "cm-live-frontmatter-fence",
    });
    expect(c.marks).toContainEqual({
      from: 4,
      to: 7,
      className: "cm-live-frontmatter-key",
    });
  });

  it("accepts CRLF fences", () => {
    const { ctx } = makeContext("---\r\nkey: v\r\n---\r\nbody\r\n");
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    // CodeMirror normalizes CRLF to LF when it builds the document.
    const normalized = ctx.state.doc.toString();
    expect(c.lines).toContainEqual({
      pos: normalized.indexOf("\n---") + 1,
      className: "cm-live-frontmatter-fence",
    });
  });

  it("rejects padded and four-dash fences", () => {
    const paddedOpener = "--- \nkey: v\n---\nbody\n";
    const paddedCollector = makeCollector();
    handleFrontmatterFallback(makeContext(paddedOpener).ctx, paddedCollector);
    expect(paddedCollector.lines).toHaveLength(0);

    for (const closer of ["--- ", "----"]) {
      const text = `---\nkey: v\n${closer}\nbody\n`;
      const c = makeCollector();
      handleFrontmatterFallback(makeContext(text).ctx, c);
      const pos = text.indexOf(`\n${closer}`) + 1;
      expect(c.lines).toContainEqual({
        pos,
        className: "cm-live-frontmatter",
      });
      expect(c.lines).not.toContainEqual({
        pos,
        className: "cm-live-frontmatter-fence",
      });
    }
  });

  it("paints a closer on the final line as draft YAML, not a fence", () => {
    const text = "---\nkey: v\n---";
    const { ctx } = makeContext(text);
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toContainEqual({
      pos: 0,
      className: "cm-live-frontmatter-fence",
    });
    expect(c.lines).toContainEqual({
      pos: 11,
      className: "cm-live-frontmatter",
    });
    expect(c.lines).not.toContainEqual({
      pos: 11,
      className: "cm-live-frontmatter-fence",
    });
  });

  it("caps decoration at 200 lines", () => {
    const yaml = Array.from({ length: 205 }, (_, i) => `key${i}: v`).join("\n");
    const text = `---\n${yaml}\n---\nbody\n`;
    const { ctx } = makeContext(text);
    const c = makeCollector();
    handleFrontmatterFallback(ctx, c);
    expect(c.lines).toContainEqual({
      pos: text.indexOf("\nkey0") + 1,
      className: "cm-live-frontmatter",
    });
    expect(c.lines).not.toContainEqual({
      pos: text.indexOf("\n---") + 1,
      className: "cm-live-frontmatter",
    });
  });

  it("scans only a bounded prefix without materializing the document", () => {
    const yaml = Array.from({ length: 250 }, (_, i) => `key${i}: v`).join("\n");
    const text = `---\n${yaml}\n---\nbody\n`;
    const { ctx } = makeContext(text);
    const realDoc = ctx.state.doc;
    let maxLineRead = 0;
    let materialized = false;
    const boundedDoc = new Proxy(realDoc, {
      get(target, prop) {
        if (prop === "toString") {
          return () => {
            materialized = true;
            throw new Error("materialized");
          };
        }
        if (prop === "line") {
          return (lineNumber: number) => {
            maxLineRead = Math.max(maxLineRead, lineNumber);
            if (lineNumber > 200) {
              throw new Error(`scanned past bound at line ${lineNumber}`);
            }
            return target.line(lineNumber);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const boundedCtx = { ...ctx, state: { doc: boundedDoc } } as typeof ctx;
    const c = makeCollector();
    handleFrontmatterFallback(boundedCtx, c);

    expect(materialized).toBe(false);
    expect(maxLineRead).toBeLessThanOrEqual(200);
    expect(c.lines).toContainEqual({
      pos: realDoc.line(200).from,
      className: "cm-live-frontmatter",
    });
    expect(c.lines).not.toContainEqual({
      pos: realDoc.line(201).from,
      className: "cm-live-frontmatter",
    });
  });
});
