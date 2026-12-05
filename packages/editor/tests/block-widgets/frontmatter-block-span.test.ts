import { describe, expect, it, vi } from "vitest";
import type { BlockSource, BlockUi } from "../../src/block-widgets/registry";
import { frontmatterBlockWidget } from "../../src/block-widgets/frontmatter-block";

function sourceFor(text: string, from = 0): BlockSource {
  return {
    text,
    content: text,
    prefix: "",
    body: text,
    info: "",
    from,
    to: from + text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content) => content,
  };
}

describe("frontmatterBlockWidget strict span", () => {
  const accepted = [
    ["canonical LF", "---\ntitle: x\n---"],
    ["canonical CRLF", "---\r\ntitle: x\r\n---"],
    ["BOM + LF", "\uFEFF---\ntitle: x\n---"],
    ["BOM + CRLF", "\uFEFF---\r\ntitle: x\r\n---"],
    ["dot closer", "---\ntitle: x\n..."],
    ["empty block", "---\n---"],
    ["non-ASCII YAML", "---\ntitle: \u{1F600}\n---"],
  ] as const;

  for (const [name, text] of accepted) {
    it(`claims exactly the strict block: ${name}`, () => {
      expect(frontmatterBlockWidget.span!(sourceFor(text))).toEqual({
        from: 0,
        to: text.length,
      });
    });
  }

  it("offsets the span by the node start", () => {
    expect(frontmatterBlockWidget.span!(sourceFor("---\ntitle: x\n---", 41))).toEqual({
      from: 41,
      to: 41 + 16,
    });
  });

  it("caps a permissive node at the closer so the body stays visible", () => {
    const text = "---\ntitle: x\n...\nbody text\n";
    expect(frontmatterBlockWidget.span!(sourceFor(text))).toEqual({
      from: 0,
      to: 16,
    });
  });

  const declined = [
    ["unclosed draft", "---\ntitle: x"],
    ["padded opener", "--- \ntitle: x\n---"],
    ["padded closer", "---\ntitle: x\n--- \n"],
    ["leading whitespace", " ---\ntitle: x\n---"],
    ["four dash opener", "----\ntitle: x\n---"],
    ["four dash closer", "---\ntitle: x\n----\n"],
    ["closer inside a YAML value", "---\ntitle: '---'\nbody\n"],
  ] as const;

  for (const [name, text] of declined) {
    it(`declines: ${name}`, () => {
      expect(frontmatterBlockWidget.span!(sourceFor(text))).toBeNull();
    });
  }

  it("declines malformed YAML when the host parser returns null", () => {
    const parse = vi.fn(() => null);
    expect(
      frontmatterBlockWidget.span!(sourceFor("---\ntags:[a]\n---"), {
        frontmatter: { parse },
      }),
    ).toBeNull();
    expect(parse).toHaveBeenCalledExactlyOnceWith("---\ntags:[a]\n---\n");
  });

  it("passes only the strict block to the parser", () => {
    const parse = vi.fn(() => ({ entries: [], diagnostics: [], blockSpan: null }));
    const ui = {
      host: { frontmatter: { parse } },
    } as unknown as BlockUi<unknown>;
    frontmatterBlockWidget.mount(
      sourceFor("---\ntitle: x\n...\nbody text\n"),
      ui,
    );
    expect(parse).toHaveBeenCalledExactlyOnceWith("---\ntitle: x\n...\n");
  });
});
