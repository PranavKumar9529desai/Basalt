import { describe, expect, it } from "vitest";
import { parseWikiLinkTarget } from "../../src/syntax/wiki-links";

describe("parseWikiLinkTarget", () => {
  it("splits path, subpath and ignores the alias", () => {
    expect(parseWikiLinkTarget("Note#Heading|alias")).toEqual({
      path: "Note",
      subpath: "Heading",
    });
    expect(parseWikiLinkTarget("Note#^block-1")).toEqual({
      path: "Note",
      subpath: "^block-1",
    });
    expect(parseWikiLinkTarget("Note")).toEqual({ path: "Note" });
  });

  it("supports same-note heading links", () => {
    expect(parseWikiLinkTarget("#Heading")).toEqual({
      path: "",
      subpath: "Heading",
    });
    expect(parseWikiLinkTarget("")).toBeNull();
  });
});
