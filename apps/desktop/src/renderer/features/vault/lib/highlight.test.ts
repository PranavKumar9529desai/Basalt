import { describe, expect, it } from "vitest";
import { highlightSegments } from "./highlight";

describe("highlightSegments", () => {
  it("splits the excerpt around the matched text", () => {
    expect(highlightSegments("The alpha note", "alpha")).toEqual([
      { text: "The ", match: false },
      { text: "alpha", match: true },
      { text: " note", match: false },
    ]);
  });

  it("matches case-insensitively and keeps the source casing", () => {
    expect(highlightSegments("Alpha one", "alpha")).toEqual([
      { text: "Alpha", match: true },
      { text: " one", match: false },
    ]);
  });

  it("returns the whole text when the match is absent", () => {
    expect(highlightSegments("nothing here", "alpha")).toEqual([
      { text: "nothing here", match: false },
    ]);
    expect(highlightSegments("nothing here", null)).toEqual([
      { text: "nothing here", match: false },
    ]);
    expect(highlightSegments("nothing here", "")).toEqual([
      { text: "nothing here", match: false },
    ]);
  });

  it("highlights every occurrence, not just the first", () => {
    expect(highlightSegments("alpha and Alpha again", "alpha")).toEqual([
      { text: "alpha", match: true },
      { text: " and ", match: false },
      { text: "Alpha", match: true },
      { text: " again", match: false },
    ]);
  });

  it("does not let a lowercasing length change shift segment boundaries", () => {
    // İ (U+0130) lowercases to two code units, which broke index slicing
    // on the lowercased string: the match slice came from the original.
    expect(highlightSegments("\u0130stanbul alpha", "alpha")).toEqual([
      { text: "\u0130stanbul ", match: false },
      { text: "alpha", match: true },
    ]);
    expect(highlightSegments("\u0130stanbul alpha", "istanbul")).toEqual([
      { text: "\u0130stanbul alpha", match: false },
    ]);
  });

  it("treats overlapping and regex-special match text literally", () => {
    expect(highlightSegments("aaa", "aa")).toEqual([
      { text: "aa", match: true },
      { text: "a", match: false },
    ]);
    expect(highlightSegments("a.b aXb", "a.b")).toEqual([
      { text: "a.b", match: true },
      { text: " aXb", match: false },
    ]);
  });
});
