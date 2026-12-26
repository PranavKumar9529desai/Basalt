import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { bodyStart } from "../../src/frontmatter/body-start";
import { frontmatterBounds } from "../../src/pure/frontmatter";

const doc = (...lines: string[]) => Text.of(lines);

/** String-path reference: strict scanner plus the blank-line caret skip. */
function stringBodyStart(text: string): number {
  const bounds = frontmatterBounds(text);
  if (!bounds) return 0;
  let pos = bounds.bodyStart;
  while (pos < text.length) {
    const nl = text.indexOf("\n", pos);
    const lineEnd =
      nl < 0
        ? text.length
        : nl > pos && text.charCodeAt(nl - 1) === 13
          ? nl - 1
          : nl;
    if (text.slice(pos, lineEnd).trim() !== "") break;
    pos = nl < 0 ? text.length : nl + 1;
  }
  return pos;
}

const parityCases = [
  { name: "empty document", text: "" },
  { name: "no frontmatter", text: "# Heading\nbody\n" },
  {
    name: "normal closed block",
    text: "---\ntitle: x\n---\n# Heading\nbody\n",
  },
  {
    name: "blank lines after fence",
    text: "---\ntitle: x\n---\n\n   \n\n# Heading\n",
  },
  { name: "only blank body", text: "---\ntitle: x\n---\n\n   " },
  { name: "BOM + LF", text: "\uFEFF---\ntitle: x\n---\n\nbody\n" },
  { name: "CRLF", text: "---\r\ntitle: x\r\n---\r\n\r\nbody\r\n" },
  {
    name: "CRLF + BOM",
    text: "\uFEFF---\r\ntitle: x\r\n---\r\n\r\nbody\r\n",
  },
  { name: "dot closer", text: "---\ntitle: x\n...\n\nbody\n" },
  { name: "padded opener", text: "--- \ntitle: x\n---\nbody\n" },
  { name: "padded closer", text: "---\ntitle: x\n--- \nbody\n" },
  { name: "leading-space opener", text: " ---\ntitle: x\n---\nbody\n" },
  { name: "four-dash opener", text: "----\ntitle: x\n---\nbody\n" },
  { name: "four-dash closer", text: "---\ntitle: x\n----\nbody\n" },
  { name: "closer on final line", text: "---\ntitle: x\n---" },
  { name: "closer with trailing newline", text: "---\ntitle: x\n---\n" },
  { name: "unclosed block", text: "---\ntitle: x\nbody\n" },
  {
    name: "inline fence in value",
    text: "---\ntitle: '---'\n---\n\nbody\n",
  },
  { name: "leading blank line", text: "\n---\ntitle: x\n---\nbody\n" },
  {
    name: "205-line block",
    text: `---\n${Array.from({ length: 205 }, (_, i) => `key${i}: v`).join("\n")}\n---\n\nbody\n`,
  },
] as const;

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

  it("returns 0 for a closer on the final line (no strict bounds)", () => {
    expect(bodyStart(doc("---", "title: x", "---"))).toBe(0);
  });

  it("returns the document end when the closer has its newline", () => {
    const text = doc("---", "title: x", "---", "");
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

  it("accepts a leading BOM", () => {
    const text = doc("\uFEFF---", "title: x", "---", "", "body");
    expect(bodyStart(text)).toBe(text.line(5).from);
  });

  it("accepts CRLF line endings", () => {
    const text = doc("---\r", "title: x\r", "---\r", "\r", "body");
    expect(bodyStart(text)).toBe(text.line(5).from);
  });

  it("rejects padded fences and four dashes", () => {
    expect(bodyStart(doc("--- ", "title: x", "---", "body"))).toBe(0);
    expect(bodyStart(doc(" ---", "title: x", "---", "body"))).toBe(0);
    expect(bodyStart(doc("----", "title: x", "---", "body"))).toBe(0);
    expect(bodyStart(doc("---", "title: x", "--- ", "body"))).toBe(0);
    expect(bodyStart(doc("---", "title: x", "----", "body"))).toBe(0);
  });

  it("scans CodeMirror Text without materializing the document string", () => {
    const text = doc("---", "title: x", "---", "", "body");
    let materialized = false;
    const protectedDoc = new Proxy(text, {
      get(target, prop) {
        if (prop === "toString") {
          return () => {
            materialized = true;
            throw new Error("materialized");
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    expect(bodyStart(protectedDoc)).toBe(text.line(5).from);
    expect(materialized).toBe(false);
  });
});

describe("bodyStart parity with the strict string scanner", () => {
  for (const testCase of parityCases) {
    it(testCase.name, () => {
      const textDoc = Text.of(testCase.text.split("\n"));
      expect(bodyStart(textDoc)).toBe(stringBodyStart(testCase.text));
    });
  }
});
