import { describe, expect, it, vi } from "vitest";
import { createEditorState } from "../_helpers/parse-markdown";
import {
  findSubpathOffset,
  findSubpathResolution,
  subpathResolverFacet,
} from "../../src/preview/subpath";
import type { SubpathResolution } from "../../src/types";

const DOC = "# Alpha\n\n## Beta Section\n\nBody\n";

const resolution = (from: number, to = from + 7): SubpathResolution => ({
  kind: "heading",
  from,
  to,
  label: "Alpha",
  dedent: 0,
  marker: null,
  text: "",
});

describe("findSubpathOffset", () => {
  it("returns null when the host has not injected a canonical resolver", () => {
    const state = createEditorState(DOC);
    expect(findSubpathOffset(state, "#alpha")).toBeNull();
    expect(findSubpathResolution(state, "#alpha")).toBeNull();
  });

  it("delegates the whole document and subpath to the canonical resolver", () => {
    const resolve = vi.fn((_text: string, subpath: string) =>
      subpath === "#alpha" ? resolution(2) : null,
    );
    const state = createEditorState(DOC, {
      extensions: [subpathResolverFacet.of(resolve)],
    });

    expect(findSubpathOffset(state, "#alpha")).toBe(2);
    expect(resolve).toHaveBeenCalledWith(DOC, "#alpha");
    expect(findSubpathResolution(state, "#beta")).toBeNull();
  });

  it("exposes the full resolved range, not only its start", () => {
    const state = createEditorState(DOC, {
      extensions: [
        subpathResolverFacet.of(() => resolution(2, 30)),
      ],
    });
    expect(findSubpathResolution(state, "whatever")).toEqual(resolution(2, 30));
    expect(findSubpathOffset(state, "whatever")).toBe(2);
  });
});
