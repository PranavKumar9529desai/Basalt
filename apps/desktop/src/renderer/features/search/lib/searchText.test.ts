// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  cleanMarkdownSnippet,
  exactTitleHighlights,
  queryMatchIndices,
  windowSnippet,
} from "./searchText";

describe("search text helpers", () => {
  it("windows long snippets around highlights and shifts offsets", () => {
    const text = `${"x".repeat(60)}needle tail`;
    const result = windowSnippet(text, [{ start: 60, end: 66 }]);
    expect(result.text.startsWith("…")).toBe(true);
    expect(result.text.slice(result.highlights[0]!.start, result.highlights[0]!.end)).toBe(
      "needle",
    );
  });

  it("cleans common markdown syntax for plain prose snippets", () => {
    expect(cleanMarkdownSnippet("## [Title](Link) and **bold** `code`")).toBe(
      "[Title](Link) and bold code",
    );
    expect(cleanMarkdownSnippet("- [[notes/a|Alias]] note")).toBe("Alias note");
  });

  it("finds exact title highlights and greedy query match indices", () => {
    expect(exactTitleHighlights("Alpha alpha", "ALPHA")).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
    ]);
    expect(queryMatchIndices("Mainframe", "mnf")).toEqual([0, 3, 4]);
    expect(queryMatchIndices("Mainframe", "zz")).toEqual([]);
  });
});
