import { describe, expect, it } from "vitest";
import { collectNoteOutline } from "../../src/preview/outline";

describe("collectNoteOutline", () => {
  it("collects ATX/setext headings and block ids in order", () => {
    const outline = collectNoteOutline(
      [
        "# Alpha",
        "",
        "Setext Heading",
        "--------------",
        "",
        "Paragraph ^block-1",
        "## Beta ##",
      ].join("\n"),
    );
    expect(outline.headings).toEqual([
      "Alpha",
      "Setext Heading",
      "Beta",
    ]);
    expect(outline.blocks).toEqual(["block-1"]);
  });

  it("does not treat a lone == line as a heading underline", () => {
    const outline = collectNoteOutline(["==word==", "==", "", "Real", "===="].join("\n"));
    expect(outline.headings).toEqual(["Real"]);
  });

  it("ignores indented code and inline carets", () => {
    const outline = collectNoteOutline(
      ["    # not a heading", "E = mc^2", "text ^not-a-block more"].join("\n"),
    );
    expect(outline.headings).toEqual([]);
    expect(outline.blocks).toEqual([]);
  });
});
