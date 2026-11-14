import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { bodyStart } from "../../src/frontmatter/body-start";

const doc = (...lines: string[]) => Text.of(lines);

describe("bodyStart", () => {
  it("is 0 when the document has no frontmatter", () => {
    expect(bodyStart(doc("# Heading", "body"))).toBe(0);
    expect(bodyStart(Text.empty)).toBe(0);
  });

  it("starts after a closed frontmatter block and its blank line", () => {
    const text = doc("---", "title: x", "---", "", "# Heading", "body");
    expect(bodyStart(text)).toBe(text.line(5).from);
  });

  it("starts on the first body line when no blank line follows the fence", () => {
    const text = doc("---", "title: x", "---", "# Heading");
    expect(bodyStart(text)).toBe(text.line(4).from);
  });

  it("skips every leading blank line in the body", () => {
    const text = doc("---", "title: x", "---", "", "   ", "# Heading");
    expect(bodyStart(text)).toBe(text.line(6).from);
  });

  it("returns the document end for a frontmatter-only note", () => {
    const text = doc("---", "title: x", "---");
    expect(bodyStart(text)).toBe(text.length);
  });

  it("returns the document end when the rest of the body is blank", () => {
    const text = doc("---", "title: x", "---", "", "   ");
    expect(bodyStart(text)).toBe(text.length);
  });

  it("uses 0 for an unclosed block", () => {
    expect(bodyStart(doc("---", "title: x", "body"))).toBe(0);
  });

  it("accepts the YAML end marker `...`", () => {
    const text = doc("---", "title: x", "...", "", "# Heading");
    expect(bodyStart(text)).toBe(text.line(5).from);
  });

  it("does not treat a fence after leading content as frontmatter", () => {
    expect(bodyStart(doc("", "---", "title: x", "---", "# Heading"))).toBe(0);
  });

  it("requires the opening fence exactly at the line start", () => {
    expect(bodyStart(doc(" ---", "title: x", "---", "# Heading"))).toBe(0);
  });

  it("finds a closing fence beyond 200 lines", () => {
    const text = Text.of([
      "---",
      ...Array.from({ length: 205 }, (_, i) => `key${i}: value`),
      "---",
      "",
      "# Heading",
    ]);
    expect(bodyStart(text)).toBe(text.line(209).from);
  });
});
