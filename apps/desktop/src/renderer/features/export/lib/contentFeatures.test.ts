import { describe, expect, it } from "vitest";

import { detectFeatures, EMPTY_CONTENT_FEATURES } from "./contentFeatures";

describe("detectFeatures", () => {
  it("reports nothing for an empty note", () => {
    expect(detectFeatures("")).toEqual(EMPTY_CONTENT_FEATURES);
    expect(detectFeatures("just plain prose\nwith two lines")).toEqual(
      EMPTY_CONTENT_FEATURES,
    );
  });

  it("detects frontmatter, including under CRLF", () => {
    expect(detectFeatures("---\ntitle: x\n---\nbody").hasFrontmatter).toBe(true);
    // CRLF notes used to miss the gate, silently disabling
    // include-properties on export.
    expect(detectFeatures("---\r\ntitle: x\r\n---\r\nbody").hasFrontmatter)
      .toBe(true);
    // A fence that is not at byte 0 is body text, not frontmatter.
    expect(detectFeatures("intro\n---\ntitle: x\n---").hasFrontmatter).toBe(
      false,
    );
  });

  it("detects markdown images and Obsidian embeds", () => {
    expect(detectFeatures("![alt](img.png)").hasImages).toBe(true);
    expect(detectFeatures("![[diagram.png]]").hasImages).toBe(true);
    expect(detectFeatures("[a link](x.md)").hasImages).toBe(false);
  });

  it("detects tables only on pipe rows", () => {
    expect(detectFeatures("| a | b |\n| - | - |\n| 1 | 2 |").hasTables).toBe(
      true,
    );
    expect(detectFeatures("indented | pipe | row").hasTables).toBe(false);
  });

  it("detects backtick and tilde fences", () => {
    expect(detectFeatures("```js\ncode\n```").hasCodeBlocks).toBe(true);
    expect(detectFeatures("~~~\ncode\n~~~").hasCodeBlocks).toBe(true);
    expect(detectFeatures("inline `code` span").hasCodeBlocks).toBe(false);
  });
});
