import { describe, expect, it } from "vitest";
import { createEditorState } from "../_helpers/parse-markdown";
import { findSubpathOffset } from "../../src/preview/subpath";

const DOC = [
  "# Alpha",
  "",
  "## Beta Section",
  "",
  "Body ^block-1",
  "",
  "Setext",
  "------",
].join("\n");

describe("findSubpathOffset", () => {
  it("resolves ATX and setext headings case-insensitively", () => {
    const state = createEditorState(DOC);
    expect(findSubpathOffset(state, "#alpha")).toBe(0);
    expect(findSubpathOffset(state, "Beta Section")).toBe(
      state.doc.line(3).from,
    );
  });

  it("does not resolve a lone == line as a heading", () => {
    const state = createEditorState(["==word==", "=="].join("\n"));
    expect(findSubpathOffset(state, "#==word==")).toBeNull();
  });

  it("resolves a block id", () => {
    const state = createEditorState(DOC);
    expect(findSubpathOffset(state, "#^block-1")).toBe(state.doc.line(5).from);
  });

  it("returns null for missing targets", () => {
    const state = createEditorState(DOC);
    expect(findSubpathOffset(state, "#nope")).toBeNull();
    expect(findSubpathOffset(state, "#^nope")).toBeNull();
    expect(findSubpathOffset(state, "")).toBeNull();
  });
});
